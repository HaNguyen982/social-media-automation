import { Server } from 'node:net';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose, { type Connection, type Model } from 'mongoose';
import request from 'supertest';
import { InternalApiKeyGuard } from '../src/auth/internal-api-key.guard';
import { HealthController } from '../src/health.controller';
import { MedicalReviewerGuard } from '../src/auth/medical-reviewer.guard';
import { ContentsController } from '../src/contents/contents.controller';
import { ContentsService } from '../src/contents/contents.service';
import { Content, ContentSchema, ContentStatus } from '../src/contents/schemas/content.schema';
import { PublishingLogsController } from '../src/publishing-logs/publishing-logs.controller';
import { PublishingLogsService } from '../src/publishing-logs/publishing-logs.service';
import { PublishingLog, PublishingLogSchema } from '../src/publishing-logs/schemas/publishing-log.schema';
import { ScheduledJob, ScheduledJobSchema } from '../src/scheduling/schedule.schema';
import { SchedulingController } from '../src/scheduling/scheduling.module';
import { SchedulingService } from '../src/scheduling/scheduling.service';
import { KnowledgeController, KnowledgeEntry, KnowledgeSchema, KnowledgeService } from '../src/knowledge/knowledge.module';
import { MediaController, MediaSchema, MediaService, MediaVideo } from '../src/media/media.module';
import { BufferVideoPublisher } from '../src/media/buffer-video-publisher';
import { VideoRenderer } from '../src/media/video-renderer';
import { runWf03, type Json } from './fixtures/wf03';

const binary = process.env.PHASE03_TEST_MONGOD;
const syncFixture = process.env.PHASE031_TEST_WF03_FIXTURE;
const ttsFixture = process.env.PHASE06_TEST_TTS;
const ffmpegFixture = process.env.PHASE06_TEST_FFMPEG;
const dbTools = process.env.PHASE08_TEST_DBTOOLS;
const describeWithMongo = binary ? describe : describe.skip;
jest.setTimeout(45000);

describeWithMongo('Phase 03 with fresh MongoDB and an offline publishing provider', () => {
  const serviceKey = randomBytes(32).toString('hex');
  const reviewerKey = randomBytes(32).toString('hex');
  const config = new Map([
    ['INTERNAL_API_KEY', serviceKey],
    ['MEDICAL_REVIEWER_ID', 'fixture-reviewer'],
    ['MEDICAL_REVIEWER_KEY_SHA256', createHash('sha256').update(reviewerKey).digest('hex')],
  ]);
  let app: INestApplication;
  let connection: Connection | undefined;
  let mongo: ChildProcess | undefined;
  let directory: string | undefined;
  let fixtureUri: string;
  let model: Model<Content>;
  let logs: Model<PublishingLog>;

  beforeAll(async () => {
    if (!binary || !isAbsolute(binary)) throw new Error('PHASE03_TEST_MONGOD must be an absolute binary path');
    directory = await mkdtemp(join(tmpdir(), 'sma-phase03-db-'));
    config.set('MEDIA_ROOT', join(directory, 'media'));
    if (ttsFixture) config.set('MEDIA_TTS_BIN', ttsFixture);
    if (ffmpegFixture) config.set('MEDIA_FFMPEG_BIN', ffmpegFixture);
    const reservation = new Server();
    reservation.listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const address = reservation.address();
    if (!address || typeof address === 'string') throw new Error('Could not reserve a fixture port');
    const port = address.port;
    reservation.close();
    await once(reservation, 'close');
    mongo = spawn(binary, [
      '--dbpath', directory, '--bind_ip', '127.0.0.1', '--port', String(port),
      '--unixSocketPrefix', directory, '--logpath', join(directory, 'mongod.log'),
    ], { stdio: 'ignore' });
    await once(mongo, 'spawn');

    const socket = encodeURIComponent(join(directory, `mongodb-${port}.sock`));
    fixtureUri = `mongodb://${socket}`;
    connection = mongoose.createConnection(`${fixtureUri}/phase03_fixture`, {
      serverSelectionTimeoutMS: 12000,
    });
    await connection.asPromise();
    model = connection.model(Content.name, ContentSchema);
    logs = connection.model(PublishingLog.name, PublishingLogSchema);
    const module = await Test.createTestingModule({
      controllers: [HealthController, ContentsController, PublishingLogsController, SchedulingController, KnowledgeController, MediaController],
      providers: [
        ContentsService, PublishingLogsService, SchedulingService, KnowledgeService, InternalApiKeyGuard, MedicalReviewerGuard,
        MediaService, VideoRenderer, BufferVideoPublisher,
        { provide: ConfigService, useValue: { get: (key: string) => config.get(key) } },
        { provide: getModelToken(Content.name), useValue: model },
        { provide: getConnectionToken(), useValue: connection },
        { provide: getModelToken(PublishingLog.name), useValue: logs },
        { provide: getModelToken(ScheduledJob.name), useValue: connection.model(ScheduledJob.name, ScheduledJobSchema) },
        { provide: getModelToken(KnowledgeEntry.name), useValue: connection.model(KnowledgeEntry.name, KnowledgeSchema) },
        { provide: getModelToken(MediaVideo.name), useValue: connection.model(MediaVideo.name, MediaSchema) },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterAll(async () => {
    try {
      await app?.close();
      await connection?.destroy();
    } finally {
      if (mongo?.pid && mongo.exitCode === null && mongo.signalCode === null) {
        const exited = once(mongo, 'exit');
        mongo.kill('SIGTERM');
        await exited;
      }
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  });

  const api = () => request(app.getHttpServer());
  const endpoint = (id: string, action?: string) => `/api/contents/${id}${action ? '/' + action : ''}`;
  const action = (id: string, name: string) => api().patch(endpoint(id, name)).set('x-api-key', serviceKey);
  const ai = { decision: 'NEEDS_REVIEW', medicalIssues: ['Fixture'], explanation: 'Original AI result' };

  async function article(assessment: Json = ai) {
    return (await api().post('/api/contents').set('x-api-key', serviceKey).send({
      title: 'Bài thử Phase 03',
      topic: 'Fixture',
      body: 'Nội dung mẫu dùng riêng cho kiểm thử.',
      sourceUrls: ['https://example.org/article'],
      medicalReview: assessment,
    }).expect(201)).body;
  }

  const verification = (record: Json, decision = 'APPROVED') => ({
    contentRevision: record.contentRevision, decision, notes: 'Kiểm chứng trên dữ liệu thử',
    references: ['https://example.org/reference'],
  });
  const confirm = (record: Json, decision = 'APPROVED') =>
    action(record._id, 'medical-verification').set('x-medical-reviewer-key', reviewerKey)
      .send(verification(record, decision)).expect(200);
  const claim = (record: Json) =>
    action(record._id, 'claim-publishing').send({ contentRevision: record.contentRevision });

  async function editorial(assessment = ai) {
    const post = await article(assessment);
    return (await action(post._id, 'approve').send({}).expect(200)).body;
  }

  async function eligible() {
    const post = await editorial();
    return (await confirm(post)).body;
  }

  it('T08-01 requires MongoDB readiness in addition to process liveness', async () => {
    await api().get('/api/health').expect(200);
    await api().get('/api/health/ready').expect(200);
    const unavailable = new HealthController(mongoose.createConnection());
    await expect(unavailable.checkReadiness()).rejects.toMatchObject({ status: 503 });
  });

  (dbTools ? it : it.skip)('T08-02 restores an archive into a new fixture database and keeps prior state', async () => {
    const post = await eligible();
    const archive = join(directory!, 'test.archive.gz');
    const execute = promisify(execFile);
    await execute(join(dbTools!, 'mongodump'), ['--uri', `${fixtureUri}/phase03_fixture`, '--gzip', `--archive=${archive}`]);
    await execute(join(dbTools!, 'mongorestore'), ['--uri', fixtureUri, '--gzip', `--archive=${archive}`,
      '--nsFrom', 'phase03_fixture.*', '--nsTo', 'phase08_restore.*']);
    const restored = connection!.useDb('phase08_restore').model(Content.name, ContentSchema);
    const row = await restored.findById(post._id).lean();
    expect(row).toMatchObject({ title: post.title, status: 'APPROVED' });
    expect(row?.medicalVerifications).toHaveLength(1);
    expect(await model.findById(post._id).lean()).toMatchObject({ title: post.title, status: 'APPROVED' });
  });

  (ttsFixture && ffmpegFixture ? it : it.skip)('T06-01 renders H.264/AAC media, guards files and binds review and simulation to revision', async () => {
    const draft = await article();
    await api().post('/api/media').set('x-api-key', serviceKey).send({ contentId: draft._id }).expect(409);
    const articleReady = await eligible();
    const media = (await api().post('/api/media').set('x-api-key', serviceKey).send({ contentId: articleReady._id }).expect(201)).body;
    expect(media).toMatchObject({ state: 'READY', scriptSource: 'EXCERPT', contentRevision: articleReady.contentRevision });
    expect(media.revision).toMatch(/^[a-f0-9]{64}$/);
    expect(media.durationSeconds).toBeGreaterThan(0);
    const ffmpeg = spawn(ffmpegFixture!, ['-hide_banner', '-i', join(directory!, 'media', media._id, 'preview.mp4')]);
    let description = '';
    ffmpeg.stderr.setEncoding('utf8').on('data', (part: string) => { description += part; });
    await once(ffmpeg, 'close');
    expect(description).toMatch(/Video: h264/);
    expect(description).toMatch(/Audio: aac/);
    const base = `/api/media/${media._id}`;
    await api().get(base + '/file/video').expect(401);
    await api().get(base + '/file/video').set('x-api-key', serviceKey).set('Range', 'bytes=0-23')
      .expect(206).expect('content-type', 'video/mp4').expect(({ body }) => expect(body.toString('ascii', 4, 8)).toBe('ftyp'));
    await api().get(base + '/file/captions').set('x-api-key', serviceKey).expect(200)
      .expect(({ text }) => expect(text).toContain('00:00:00,000 -->'));
    await api().post(base + '/simulate').set('x-api-key', serviceKey).expect(409);
    const review = { revision: media.revision, decision: 'APPROVED', notes: 'Duyệt fixture kiểm thử.' };
    await api().patch(base + '/review').set('x-api-key', serviceKey).send(review).expect(403);
    await api().patch(base + '/review').set('x-api-key', serviceKey).set('x-medical-reviewer-key', reviewerKey)
      .send(review).expect(200).expect(({ body }) => expect(body.review.reviewerId).toBe('fixture-reviewer'));
    const simulate = () => api().post(base + '/simulate').set('x-api-key', serviceKey);
    expect((await Promise.all([simulate(), simulate()])).map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(await logs.countDocuments({ mediaId: media._id, logStatus: 'SIMULATED' })).toBe(1);
    await api().get('/api/publishing-history').expect(401);
    await api().get('/api/publishing-history?mode=SIMULATION').set('x-api-key', serviceKey).expect(200)
      .expect(({ body }) => expect(body).toEqual(expect.arrayContaining([expect.objectContaining({ mediaId: media._id, logStatus: 'SIMULATED' })])));
    expect((await model.findById(articleReady._id).lean())?.status).toBe('APPROVED');
  });

  it('T06-02 distinguishes an Ollama stub response from an excerpt and reports renderer failure', async () => {
    const ollama = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      message: { content: JSON.stringify({ lines: ['Kịch bản mẫu cho bài thử.'] }) },
    })));
    config.set('MEDIA_OLLAMA_URL', 'http://ollama.fixture.invalid');
    config.set('MEDIA_TTS_BIN', '/nonexistent/sma-fixture-tts');
    try {
      const articleReady = await eligible();
      await api().post('/api/media').set('x-api-key', serviceKey).send({ contentId: articleReady._id }).expect(201)
        .expect(({ body }) => expect(body).toMatchObject({ state: 'FAILED', failureStage: 'TTS_OR_FFMPEG', scriptSource: 'OLLAMA' }));
      expect(ollama).toHaveBeenCalledWith('http://ollama.fixture.invalid/api/chat', expect.objectContaining({ method: 'POST' }));
    } finally {
      ollama.mockRestore();
      config.delete('MEDIA_OLLAMA_URL');
      if (ttsFixture) config.set('MEDIA_TTS_BIN', ttsFixture);
      else config.delete('MEDIA_TTS_BIN');
    }
  });

  (ttsFixture && ffmpegFixture ? it : it.skip)('T06-03 sends reviewed video through Buffer stub and holds uncertain outcomes', async () => {
    const providerCalls: { path: string; authorized: boolean; query: string }[] = [];
    let uncertain = false;
    let providerPort = 0;
    const provider = createServer((incoming, outgoing) => {
      const chunks: Buffer[] = [];
      incoming.on('data', chunk => chunks.push(Buffer.from(chunk)));
      incoming.on('end', () => {
        const body = Buffer.concat(chunks).toString();
        const authorized = incoming.headers.authorization === 'Bearer fixture-buffer-token';
        providerCalls.push({ path: incoming.url || '', authorized, query: body });
        if (!authorized) { outgoing.writeHead(401); outgoing.end(); return; }
        if (incoming.method === 'POST' && incoming.url === '/uploads') {
          outgoing.writeHead(201, { Location: `http://127.0.0.1:${providerPort}/uploads/fixture` });
          outgoing.end();
        } else if (incoming.method === 'PATCH' && incoming.url === '/uploads/fixture') {
          outgoing.writeHead(200, { 'Content-Type': 'application/json' });
          outgoing.end(JSON.stringify({ id: 'fixture-video-asset', type: 'video', status: 'ready' }));
        } else if (incoming.method === 'POST' && incoming.url === '/graphql') {
          outgoing.writeHead(uncertain ? 503 : 200, { 'Content-Type': 'application/json' });
          outgoing.end(uncertain ? '{}' : JSON.stringify({ data: { createPost: { __typename: 'PostActionSuccess', post: {
            id: 'buffer-video-post', status: 'sent', sentAt: new Date().toISOString(),
            externalLink: 'https://www.facebook.com/12345_67890',
          } } } }));
        } else { outgoing.writeHead(404); outgoing.end(); }
      });
    });
    provider.listen(0, '127.0.0.1');
    await once(provider, 'listening');
    const address = provider.address();
    if (!address || typeof address === 'string') throw new Error('Could not start Buffer provider fixture');
    providerPort = address.port;
    config.set('BUFFER_API_KEY', 'fixture-buffer-token');
    config.set('BUFFER_ORGANIZATION_ID', 'fixture-org');
    config.set('BUFFER_CHANNEL_ID', 'fixture-channel');
    config.set('BUFFER_API_URL', `http://127.0.0.1:${providerPort}/graphql`);
    config.set('BUFFER_UPLOADS_URL', `http://127.0.0.1:${providerPort}/uploads`);
    const createReviewedVideo = async () => {
      const post = await eligible();
      const video = (await api().post('/api/media').set('x-api-key', serviceKey).send({ contentId: post._id }).expect(201)).body;
      await api().patch(`/api/media/${video._id}/review`).set('x-api-key', serviceKey)
        .set('x-medical-reviewer-key', reviewerKey)
        .send({ revision: video.revision, decision: 'APPROVED', notes: 'Duyệt fixture an toàn.' }).expect(200);
      return { post, video };
    };
    try {
      const simulated = await createReviewedVideo();
      await api().post(`/api/media/${simulated.video._id}/simulate`).set('x-api-key', serviceKey).expect(201);
      expect(providerCalls).toHaveLength(0);
      expect(await model.findById(simulated.post._id).lean()).toMatchObject({ status: 'APPROVED', publishedAt: null });
      expect(await logs.countDocuments({ mediaId: simulated.video._id, publishingMode: 'SIMULATION', logStatus: 'SIMULATED' })).toBe(1);

      const first = await createReviewedVideo();
      const submit = () => api().post(`/api/media/${first.video._id}/publish`).set('x-api-key', serviceKey);
      const sent = await Promise.all([submit(), submit()]);
      expect(sent.map(({ status }) => status).sort((left, right) => left - right)).toEqual([201, 409]);
      expect(await model.findById(first.post._id).lean()).toMatchObject({ status: 'PUBLISHED', reconciliationStatus: 'CONFIRMED' });
      expect(await connection!.model(MediaVideo.name, MediaSchema).findById(first.video._id).lean())
        .toMatchObject({ state: 'PUBLISHED', bufferPostId: 'buffer-video-post' });
      expect(await logs.countDocuments({ mediaId: first.video._id, publishingMode: 'LIVE', logStatus: 'SUCCESS' })).toBe(1);
      expect(providerCalls.filter(call => call.path === '/graphql')).toHaveLength(1);

      uncertain = true;
      const second = await createReviewedVideo();
      const submitUncertain = () => api().post(`/api/media/${second.video._id}/publish`).set('x-api-key', serviceKey);
      await submitUncertain().expect(409);
      await submitUncertain().expect(409);
      expect(await model.findById(second.post._id).lean()).toMatchObject({ status: 'PUBLISHING', reconciliationStatus: 'NEEDS_MANUAL_REVIEW' });
      expect(await connection!.model(MediaVideo.name, MediaSchema).findById(second.video._id).lean())
        .toMatchObject({ state: 'NEEDS_MANUAL_REVIEW' });
      expect(providerCalls.filter(call => call.path === '/graphql')).toHaveLength(2);
      expect(await logs.countDocuments({ mediaId: second.video._id, publishingMode: 'LIVE', logStatus: 'FAILED' })).toBe(1);
      expect(providerCalls.every(call => call.authorized)).toBe(true);
      expect(providerCalls.filter(call => call.path === '/graphql')[0].query).toContain('fixture-video-asset');
    } finally {
      const closed = once(provider, 'close');
      provider.close();
      await closed;
      for (const key of ['BUFFER_API_KEY', 'BUFFER_ORGANIZATION_ID', 'BUFFER_CHANNEL_ID', 'BUFFER_API_URL', 'BUFFER_UPLOADS_URL']) config.delete(key);
    }
  });

  it('T05-01 protects knowledge, checks the current revision, and persists authoritative provenance', async () => {
    const endpoint = '/api/knowledge';
    const payload = { title: 'Fixture source', summary: 'Kiểm thử nội dung tham chiếu.', kind: 'DISEASE', tradition: 'WESTERN',
      sources: [{ title: 'Fixture organization', url: 'https://example.org/source' }] };
    await api().get(endpoint).expect(401);
    await api().post(endpoint).set('x-api-key', serviceKey).send({ ...payload, sources: [{ title: 'HTTP', url: 'http://example.org' }] }).expect(400);
    const created = (await api().post(endpoint).set('x-api-key', serviceKey).send(payload).expect(201)).body;
    await api().get(`${endpoint}?tradition=WESTERN&kind=DISEASE&q=fixture`).set('x-api-key', serviceKey)
      .expect(200).expect(({ body }) => expect(body).toEqual(expect.arrayContaining([expect.objectContaining({ _id: created._id })])));
    await api().get(`${endpoint}?tradition=EASTERN&q=fixture`).set('x-api-key', serviceKey)
      .expect(200).expect(({ body }) => expect(body).toHaveLength(0));
    const select = () => api().post(`${endpoint}/context`).set('x-api-key', serviceKey).send({ ids: [created._id] });
    await select().expect(409);
    await api().patch(`${endpoint}/${created._id}/verify-sources`).set('x-api-key', serviceKey).send({ revision: created.revision }).expect(200);
    await select().expect(201).expect(({ body }) => expect(body[0]).toMatchObject({ id: created._id, revision: created.revision }));
    const post = () => api().post('/api/contents').set('x-api-key', serviceKey).send({
      title: 'Bài Fixture Provenance', topic: 'Fixture', body: 'Nội dung tổng hợp dùng để kiểm thử.',
      knowledgeRefs: [{ id: created._id, revision: created.revision }], sourceUrls: ['https://example.org/generated'],
    });
    await post().expect(201).expect(({ body }) => {
      expect(body.sourceUrls).toEqual([payload.sources[0].url]);
      expect(body.knowledgeRefs).toEqual([{ id: created._id, revision: created.revision }]);
      expect(body.publishingEligibility.eligible).toBe(false);
    });
    await api().patch(`${endpoint}/${created._id}`).set('x-api-key', serviceKey).send({ ...payload, summary: 'Updated fixture.' }).expect(200);
    await api().patch(`${endpoint}/${created._id}/verify-sources`).set('x-api-key', serviceKey).send({ revision: created.revision }).expect(409);
    await post().expect(409);
    await api().delete(`${endpoint}/${created._id}`).set('x-api-key', serviceKey).expect(200);
  });

  it('T04-01 accepts an explicit timezone, rejects duplicate jobs and protects the tick', async () => {
    const runAt = new Date(Date.now() + 600000).toISOString();
    const payload = { kind: 'GENERATE', topic: '  Fixture scheduling ', runAt };
    await api().post('/api/schedules').send(payload).expect(401);
    await api().post('/api/schedules/run-due').expect(401);
    const created = await api().post('/api/schedules').set('x-api-key', serviceKey).send(payload).expect(201);
    await api().post('/api/schedules').set('x-api-key', serviceKey)
      .send({ ...payload, topic: 'fixture scheduling', runAt: runAt.replace('Z', '+00:00') }).expect(409);
    await api().delete(`/api/schedules/${created.body._id}`).set('x-api-key', serviceKey).expect(200);
  });

  it('T04-02 concurrent ticks simulate once and block content without medical verification', async () => {
    const ready = await eligible();
    const pending = await editorial();
    const runAt = new Date(Date.now() + 600000).toISOString();
    for (const post of [ready, pending]) {
      await api().post('/api/schedules').set('x-api-key', serviceKey)
        .send({ kind: 'PUBLISH', contentId: post._id, runAt }).expect(201);
    }
    const scheduler = app.get(SchedulingService);
    const tick = new Date(Date.now() + 900000);
    const results = (await Promise.all([scheduler.runDue(tick), scheduler.runDue(tick)])).flat();
    expect(results).toHaveLength(2);
    expect(results.map(({ status }) => status)).toEqual(expect.arrayContaining(['BLOCKED', 'SIMULATED']));
    expect(await logs.countDocuments({ contentId: ready._id, logStatus: 'SIMULATED' })).toBe(1);
    expect(await logs.countDocuments({ contentId: pending._id })).toBe(0);
    const updated = await model.findById(ready._id).lean();
    expect(updated?.status).toBe('APPROVED');
    expect(updated?.publishingAttemptId).toBeFalsy();
    expect(updated?.publishedAt).toBeFalsy();
  });

  it('T04-03 hands generation to the configured WF01 stub once', async () => {
    const target = 'http://wf01.fixture.invalid/webhook/generate';
    config.set('N8N_WF01_WEBHOOK_URL', target);
    config.set('N8N_WEBHOOK_SECRET', 'fixture-only');
    const dispatch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 202 }));
    try {
      const scheduler = app.get(SchedulingService);
      const runAt = new Date(Date.now() + 600000).toISOString();
      await api().post('/api/schedules').set('x-api-key', serviceKey)
        .send({ kind: 'GENERATE', topic: 'Fixture WF01', runAt }).expect(201);
      const tick = new Date(Date.now() + 900000);
      expect(await scheduler.runDue(tick)).toMatchObject([{ status: 'DISPATCHED' }]);
      expect(await scheduler.runDue(tick)).toHaveLength(0);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith(target, expect.objectContaining({
        method: 'POST', body: JSON.stringify({ topic: 'Fixture WF01' }), redirect: 'error',
      }));
    } finally {
      dispatch.mockRestore();
      config.delete('N8N_WF01_WEBHOOK_URL');
      config.delete('N8N_WEBHOOK_SECRET');
    }
  });

  it('T03-01 preserves AI assessment and allows only one editorial decision under contention', async () => {
    const post = await article();
    const approved = await action(post._id, 'approve').send({}).expect(200);
    expect(approved.body).toMatchObject({ medicalReview: ai, status: 'APPROVED', reviewStatus: 'HUMAN_APPROVED' });
    const candidate = await article();
    const decisions = await Promise.all([
      action(candidate._id, 'approve').send({}),
      action(candidate._id, 'reject').send({}),
    ]);
    expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it.each(['NEEDS_REVIEW', 'APPROVED'])('T03-02 AI %s and editorial approval alone are blocked', async (decision) => {
    const post = await editorial({ ...ai, decision });
    expect(post.publishingEligibility).toMatchObject({ eligible: false, code: 'MEDICAL_VERIFICATION_REQUIRED' });
    expect((await claim(post).expect(409)).body.code).toBe('MEDICAL_VERIFICATION_REQUIRED');
  });

  it('T03-03 denies missing credentials, forged reviewer identity, an internal key as reviewer key, and unconfigured reviewer', async () => {
    const post = await editorial();
    await api().patch(endpoint(post._id, 'medical-verification')).send(verification(post)).expect(401);
    await action(post._id, 'medical-verification').send(verification(post)).expect(403);
    await action(post._id, 'medical-verification').set('x-medical-reviewer-key', serviceKey).send(verification(post)).expect(403);
    await action(post._id, 'medical-verification').set('x-medical-reviewer-key', reviewerKey)
      .send({ ...verification(post), reviewerId: 'client-identity' }).expect(400);
    config.delete('MEDICAL_REVIEWER_ID');
    try {
      await action(post._id, 'medical-verification').set('x-medical-reviewer-key', reviewerKey).send(verification(post)).expect(503);
    } finally {
      config.set('MEDICAL_REVIEWER_ID', 'fixture-reviewer');
    }
    expect((await model.findById(post._id).lean())?.medicalVerifications).toBeUndefined();
  });

  it('T03-04 binds the verified revision to the server-configured identity and keeps audit history', async () => {
    const post = await editorial();
    const session = await api().post('/api/contents/medical-reviewer/session')
      .set('x-api-key', serviceKey).set('x-medical-reviewer-key', reviewerKey).expect(201);
    expect(session.body).toEqual({ reviewerId: 'fixture-reviewer' });
    await confirm(post, 'REJECTED');
    await confirm(post);
    const stored = (await model.findById(post._id).lean())?.medicalVerifications;
    expect(stored).toHaveLength(2);
    expect(stored?.[1]).toMatchObject({
      decision: 'APPROVED',
      notes: verification(post).notes,
      references: verification(post).references,
      reviewerId: 'fixture-reviewer',
      verifiedAt: expect.any(Date),
      revision: post.contentRevision,
    });
    const view = await api().get(endpoint(post._id)).expect(200);
    expect(view.body.medicalVerifications).toBeUndefined();
    expect(view.body.medicalReview).toEqual(ai);
  });

  it('T03-05 qualifies the current revision after editorial and medical approval, without overriding REJECTED AI', async () => {
    const post = await eligible();
    expect(post.publishingEligibility.eligible).toBe(true);
    await claim({ ...post, contentRevision: '0'.repeat(64) }).expect(409);
    const accepted = await claim(post).expect(200);
    expect(accepted.body).toMatchObject({ status: 'PUBLISHING', reconciliationStatus: 'PENDING', publishingAttemptId: expect.any(String) });
    const aiRejected = await confirm(await editorial({ ...ai, decision: 'REJECTED' }));
    expect(aiRejected.body.publishingEligibility.code).toBe('AI_REJECTED');
  });

  it('T03-06 takes the latest rejected verification into account', async () => {
    const rejected = await confirm(await eligible(), 'REJECTED');
    expect(rejected.body.publishingEligibility.code).toBe('MEDICAL_VERIFICATION_REJECTED');
    await claim(rejected.body).expect(409);
  });

  it('T03-07 invalidates verification and rejects stale submissions when content changes', async () => {
    const post = await eligible();
    await model.updateOne({ _id: post._id }, { $set: { sourceUrls: ['https://example.org/revised'] } });
    const updated = await api().get(endpoint(post._id)).expect(200);
    expect(updated.body.publishingEligibility.code).toBe('MEDICAL_VERIFICATION_OUTDATED');
    await claim(post).expect(409);
    await action(post._id, 'medical-verification').set('x-medical-reviewer-key', reviewerKey)
      .send(verification(post)).expect(409);
    expect((await confirm(updated.body)).body.publishingEligibility.eligible).toBe(true);
  });

  it('T03-08 blocks already published and mismatched callback attempts', async () => {
    const post = await eligible();
    const attempt = (await claim(post).expect(200)).body.publishingAttemptId;
    const evidence = { facebookPostId: '123_456', bufferPostId: 'fixture-buffer', facebookPostUrl: 'https://www.facebook.com/123_456' };
    await action(post._id, 'publish').send(evidence).expect(409);
    await action(post._id, 'publish').send({ ...evidence, publishingAttemptId: randomUUID() }).expect(409);
    await action(post._id, 'publish').send({ ...evidence, publishingAttemptId: attempt }).expect(200);
    expect((await claim(post).expect(409)).body.code).toBe('ALREADY_PUBLISHED');
  });

  function providerFixture(
    callbackFailure?: 'before-write' | 'after-write' | 'reread-fails',
    providerOutcome: 'sent' | 'pending' | 'timeout' = 'sent',
  ) {
    const provider = jest.fn(async (payload: Json) => {
      expect(payload.query).toContain('Bài thử Phase 03');
      if (providerOutcome === 'timeout') throw new Error('Fixture provider timed out');
      return {
        data: { createPost: { __typename: 'PostActionSuccess', post: {
          id: 'fixture-buffer', status: providerOutcome, sentAt: new Date().toISOString(),
          externalLink: 'https://www.facebook.com/123_456',
        } } },
      };
    });
    return {
      provider,
      http: async (node: string, method: string, url: string, body?: Json) => {
        if (node === 'Publish via Buffer') {
          expect(method).toBe('POST');
          return provider(body!);
        }
        const target = new URL(url);
        if (target.origin !== 'http://backend:3000' || !target.pathname.startsWith('/api/')) {
          throw new Error('Fixture rejected non-Backend URL');
        }
        if ((callbackFailure === 'before-write' || callbackFailure === 'reread-fails') && node === 'Update Published Content') {
          throw new Error('Fixture callback unavailable before persistence');
        }
        if (callbackFailure === 'reread-fails' && node === 'Verify Content Status After Publish Error') {
          throw new Error('Fixture reconciliation read unavailable');
        }
        const agent = api();
        const operation = method === 'GET' ? agent.get(target.pathname) :
          method === 'PATCH' ? agent.patch(target.pathname) : agent.post(target.pathname);
        const response = await operation.set('x-api-key', serviceKey).send(body);
        if (response.status >= 400) throw new Error(`Fixture Backend HTTP ${response.status}`);
        if (callbackFailure === 'after-write' && node === 'Update Published Content') {
          throw new Error('Fixture callback response lost after persistence');
        }
        return response.body;
      },
    };
  }

  const webhook = (post: Json) => ({ contentId: post._id, contentRevision: post.contentRevision });

  it('T03-09 uses real MongoDB claim with two concurrent workflow calls and sends to the stub at most once', async () => {
    const post = await eligible();
    const { http, provider } = providerFixture();
    const results = await Promise.allSettled([
      runWf03(webhook(post), http, true), runWf03(webhook(post), http, true),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(provider).toHaveBeenCalledTimes(1);
    expect((await model.findById(post._id).lean())?.status).toBe(ContentStatus.PUBLISHED);
  });

  it('T03-10 blocks pending attempts and inconsistent APPROVED legacy rows in reconciliation', async () => {
    const post = await eligible();
    await claim(post).expect(200);
    expect((await claim(post).expect(409)).body.code).toBe('PUBLISHING');
    await model.updateOne({ _id: post._id }, { $set: { status: 'APPROVED' } });
    expect((await claim(post).expect(409)).body.code).toBe('RECONCILIATION_REQUIRED');
  });

  it('T03-11 default SIMULATION writes a simulation log and leaves real publishing state unchanged', async () => {
    const post = await eligible();
    const { http, provider } = providerFixture();
    const visited = await runWf03({ ...webhook(post), publishingMode: 'LIVE' }, http);
    expect(visited).toContain('Save Simulation Log');
    expect(visited).not.toContain('Claim Content for Publishing');
    expect(provider).not.toHaveBeenCalled();
    expect(await logs.findOne({ contentId: post._id }).lean()).toMatchObject({
      logStatus: 'SIMULATED', publishingMode: 'SIMULATION',
    });
    expect(await model.findById(post._id).lean()).toMatchObject({
      status: 'APPROVED', reconciliationStatus: 'NOT_REQUIRED', facebookPostId: '', publishedAt: null,
    });
    await api().post('/api/publishing-logs').send({}).expect(401);
  });

  (syncFixture ? it : it.skip)('T031-01 sync candidate only writes simulation logs even with LIVE input', async () => {
    const post = await eligible();
    const definition = JSON.parse(readFileSync(syncFixture!, 'utf8'));
    const { http, provider } = providerFixture();
    const before = await model.findById(post._id).lean();
    const simulated = await runWf03({ ...webhook(post), publishingMode: 'LIVE' }, http, false, definition);
    expect(simulated).toContain('Save Simulation Log');
    const forced = await runWf03(webhook(post), http, true, definition);
    expect(forced.at(-1)).toBe('Check Publishing Mode');
    for (const path of [simulated, forced]) {
      expect(path).not.toContain('Claim Content for Publishing');
      expect(path).not.toContain('Update Published Content');
    }
    expect(provider).not.toHaveBeenCalled();
    expect(await logs.find({ contentId: post._id }).lean()).toEqual([
      expect.objectContaining({ logStatus: 'SIMULATED', publishingMode: 'SIMULATION' }),
    ]);
    expect(await model.findById(post._id).lean()).toEqual(before);
  });

  it.each(['before-write', 'after-write', 'reread-fails'] as const)(
    'T03-12 callback fails %s without provider retry',
    async (failure) => {
      const post = await eligible();
      const { http, provider } = providerFixture(failure);
      const visited = await runWf03(webhook(post), http, true);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(visited).toContain('Verify Content Status After Publish Error');
      if (failure === 'after-write') {
        expect(visited).not.toContain('Mark Needs Manual Review');
        expect(await model.findById(post._id).lean()).toMatchObject({ status: 'PUBLISHED', reconciliationStatus: 'CONFIRMED' });
      } else {
        expect(visited).toContain('Mark Needs Manual Review');
        expect(await model.findById(post._id).lean()).toMatchObject({
          status: 'PUBLISHING', reconciliationStatus: 'NEEDS_MANUAL_REVIEW', bufferPostId: 'fixture-buffer',
        });
      }
      await claim(post).expect(409);
    },
  );

  it.each(['pending', 'timeout'] as const)('T03-12 provider %s leaves the claim held for reconciliation', async (outcome) => {
    const post = await eligible();
    const { http, provider } = providerFixture(undefined, outcome);
    const visited = await runWf03(webhook(post), http, true);
    expect(visited).toContain('Mark Needs Manual Review');
    expect(visited).not.toContain('Update Published Content');
    expect(provider).toHaveBeenCalledTimes(1);
    expect(await model.findById(post._id).lean()).toMatchObject({
      status: 'PUBLISHING', reconciliationStatus: 'NEEDS_MANUAL_REVIEW', facebookPostId: '', publishedAt: null,
    });
    await claim(post).expect(409);
  });

  it('T03-14 reads legacy documents without inferring medical verification', async () => {
    const legacy = await model.create({
      title: 'Legacy', topic: 'Fixture', body: 'Legacy content', status: 'APPROVED',
      reviewStatus: 'HUMAN_APPROVED', requiresHumanReview: false, medicalReview: { ...ai, decision: 'APPROVED' },
    });
    const found = await api().get(endpoint(legacy.id)).expect(200);
    expect(found.body.publishingEligibility.code).toBe('MEDICAL_VERIFICATION_REQUIRED');
    expect(found.body.medicalVerification).toBeUndefined();
    await claim(found.body).expect(409);
  });
});
