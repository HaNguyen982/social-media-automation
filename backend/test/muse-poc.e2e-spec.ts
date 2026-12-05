import { Server } from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose, { type Connection } from 'mongoose';
import request from 'supertest';
import { InternalApiKeyGuard } from '../src/auth/internal-api-key.guard';
import { MuseJob, MuseJobSchema } from '../src/muse-poc/muse-job.schema';
import { MuseAgentGuard, MusePocEnabledGuard } from '../src/muse-poc/muse-agent.guard';
import { MusePocController } from '../src/muse-poc/muse-poc.controller';
import { MusePocService } from '../src/muse-poc/muse-poc.service';

const binary = process.env.PHASE03_TEST_MONGOD;
const describeWithMongo = binary ? describe : describe.skip;

describeWithMongo('Muse PoC HTTP integration with isolated MongoDB', () => {
  const internalKey = randomBytes(32).toString('hex');
  const agentToken = randomBytes(32).toString('hex');
  const config = new Map<string, string>([
    ['MUSE_POC_ENABLED', 'true'],
    ['MUSE_AGENT_TOKEN_SHA256', createHash('sha256').update(agentToken).digest('hex')],
    ['INTERNAL_API_KEY', internalKey],
  ]);
  let app: INestApplication;
  let connection: Connection;
  let mongo: ChildProcess;
  let directory: string;

  beforeAll(async () => {
    if (!binary || !isAbsolute(binary)) throw new Error('PHASE03_TEST_MONGOD must be an absolute binary path');
    directory = await mkdtemp(join(tmpdir(), 'sma-muse-test-'));
    config.set('MEDIA_ROOT', join(directory, 'media'));
    const reservation = new Server();
    reservation.listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const address = reservation.address();
    if (!address || typeof address === 'string') throw new Error('Could not reserve fixture port');
    const port = address.port;
    reservation.close();
    await once(reservation, 'close');
    mongo = spawn(binary, ['--dbpath', directory, '--bind_ip', '127.0.0.1', '--port', String(port),
      '--unixSocketPrefix', directory, '--logpath', join(directory, 'mongod.log')], { stdio: 'ignore' });
    await once(mongo, 'spawn');
    const socket = encodeURIComponent(join(directory, `mongodb-${port}.sock`));
    connection = mongoose.createConnection(`mongodb://${socket}/muse_fixture`, { serverSelectionTimeoutMS: 12000 });
    await connection.asPromise();
    const model = connection.model(MuseJob.name, MuseJobSchema);
    const module = await Test.createTestingModule({
      controllers: [MusePocController],
      providers: [MusePocService, MusePocEnabledGuard, MuseAgentGuard, InternalApiKeyGuard,
        { provide: ConfigService, useValue: { get: (key: string) => config.get(key) } },
        { provide: getModelToken(MuseJob.name), useValue: model }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  }, 30000);

  afterAll(async () => {
    await app?.close();
    await connection?.destroy();
    if (mongo?.pid && mongo.exitCode === null && mongo.signalCode === null) {
      const exited = once(mongo, 'exit'); mongo.kill('SIGTERM'); await exited;
    }
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  const api = () => request(app.getHttpServer());
  const agent = () => ({ post: (path: string) => api().post(path).set('authorization', `Bearer ${agentToken}`) });
  const create = async (type: string, topic = 'Synthetic test') => (await api().post('/api/muse/jobs')
    .set('x-api-key', internalKey).send({ type, topic, prompt: 'Synthetic prompt with enough length for validation.' })).body;
  const claim = async (type?: string) => (await agent().post('/api/muse/jobs/claim').send(type ? { type } : {})).body.job;

  it('rejects unauthenticated claims and reports an empty queue', async () => {
    await api().post('/api/muse/jobs/claim').send({}).expect(401);
    await api().post('/api/muse/jobs/claim').set('authorization', `Bearer ${'x'.repeat(64)}`).send({}).expect(401);
    await agent().post('/api/muse/jobs/claim').send({}).expect(201, { job: null });
  });

  it('fails closed while the PoC feature flag is disabled', async () => {
    config.set('MUSE_POC_ENABLED', 'false');
    await agent().post('/api/muse/jobs/claim').send({}).expect(401);
    config.set('MUSE_POC_ENABLED', 'true');
  });

  it('creates jobs only with internal auth and allows only one concurrent claim', async () => {
    await api().post('/api/muse/jobs').send({ type: 'ARTICLE', topic: 'x', prompt: 'long enough prompt' }).expect(401);
    const job = await create('ARTICLE');
    expect(job.status).toBe('PENDING');
    const claimed = await Promise.all([claim(), claim()]);
    expect(claimed.filter(Boolean)).toHaveLength(1);
    expect(claimed.find(Boolean).jobId).toBe(job.jobId);
  });

  it('completes ARTICLE JSON, protects claim identity, and rejects duplicate submission', async () => {
    await create('ARTICLE');
    const job = await claim();
    await agent().post(`/api/muse/jobs/${job.jobId}/result`).send({ claimId: 'bad-claim-id', result: { title: 'T', body: 'B' } }).expect(400);
    await agent().post(`/api/muse/jobs/${job.jobId}/result`).send({ claimId: job.claimId, result: { title: 'Bài thử', body: 'Nội dung tổng hợp chỉ dùng fixture.' } }).expect(201);
    await agent().post(`/api/muse/jobs/${job.jobId}/result`).send({ claimId: job.claimId, result: { title: 'Bài thử', body: 'Nội dung khác.' } }).expect(409);
    const stored = await api().get(`/api/muse/jobs/${job.jobId}`).set('x-api-key', internalKey).expect(200);
    expect(stored.body.status).toBe('COMPLETED');
  });

  it('accepts signature-checked image and MP4 uploads into persistent media storage', async () => {
    await create('ARTICLE_WITH_IMAGE');
    const imageJob = await claim('ARTICLE_WITH_IMAGE');
    const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
    await agent().post(`/api/muse/jobs/${imageJob.jobId}/upload`).field('claimId', imageJob.claimId)
      .field('result', JSON.stringify({ title: 'Hình thử', body: 'Nội dung fixture.' }))
      .attach('file', png, { filename: '../../unsafe.png', contentType: 'image/png' }).expect(201);
    const imageRecord = await api().get(`/api/muse/jobs/${imageJob.jobId}`).set('x-api-key', internalKey);
    expect(imageRecord.body.media.mimeType).toBe('image/png');
    expect(imageRecord.body.media.filename).not.toContain('..');
    const storedImage = await readFile(join(directory, 'media', 'muse-poc', imageJob.jobId, imageRecord.body.media.filename));
    expect(storedImage.equals(png)).toBe(true);
    expect((await stat(join(directory, 'media', 'muse-poc', imageJob.jobId, imageRecord.body.media.filename))).mode & 0o777).toBe(0o600);
    await agent().post(`/api/muse/jobs/${imageJob.jobId}/upload`).field('claimId', imageJob.claimId)
      .field('result', JSON.stringify({ title: 'Hình thử', body: 'Nội dung fixture.' }))
      .attach('file', png, { filename: 'duplicate.png', contentType: 'image/png' }).expect(409);
    const downloaded = await api().get(`/api/muse/jobs/${imageJob.jobId}/media`).set('x-api-key', internalKey).expect(200);
    expect(Buffer.from(downloaded.body)).toEqual(png);

    await create('VIDEO');
    const videoJob = await claim('VIDEO');
    const mp4 = Buffer.from([0,0,0,16,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d,0,0,0,0]);
    await agent().post(`/api/muse/jobs/${videoJob.jobId}/upload`).field('claimId', videoJob.claimId)
      .field('result', JSON.stringify({ title: 'Video thử' }))
      .attach('file', mp4, { filename: 'sample.mp4', contentType: 'video/mp4' }).expect(201);
    const videoRecord = await api().get(`/api/muse/jobs/${videoJob.jobId}`).set('x-api-key', internalKey);
    expect(videoRecord.body.media.mimeType).toBe('video/mp4');
  });

  it('rejects invalid file signatures and records failure only for the valid claimant', async () => {
    await create('ARTICLE_WITH_IMAGE');
    const job = await claim('ARTICLE_WITH_IMAGE');
    await agent().post(`/api/muse/jobs/${job.jobId}/upload`).field('claimId', job.claimId)
      .field('result', JSON.stringify({ title: 'No', body: 'No' }))
      .attach('file', Buffer.from('not an image'), { filename: 'bad.png', contentType: 'image/png' }).expect(400);
    await agent().post(`/api/muse/jobs/${job.jobId}/fail`).send({ claimId: 'x'.repeat(36), code: 'TEST', message: 'failure' }).expect(409);
    await agent().post(`/api/muse/jobs/${job.jobId}/fail`).send({ claimId: job.claimId, code: 'TEST', message: 'Bearer abcdef secret' }).expect(201);
    const stored = await api().get(`/api/muse/jobs/${job.jobId}`).set('x-api-key', internalKey);
    expect(stored.body.status).toBe('FAILED');
    expect(stored.body.error.message).not.toContain('abcdef');
  });

  it('enforces the image upload limit independently of its declared MIME type', async () => {
    await create('ARTICLE_WITH_IMAGE');
    const job = await claim('ARTICLE_WITH_IMAGE');
    const tooLarge = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.alloc(12 * 1024 * 1024 + 1)]);
    await agent().post(`/api/muse/jobs/${job.jobId}/upload`).field('claimId', job.claimId)
      .field('result', JSON.stringify({ title: 'Oversize', body: 'Fixture content.' }))
      .attach('file', tooLarge, { filename: 'oversize.png', contentType: 'image/png' }).expect(400);
  });
});
