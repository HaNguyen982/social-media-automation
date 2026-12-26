import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';

export type BufferVideoPost = {
  bufferPostId: string;
  facebookPostId: string;
  facebookPostUrl: string;
  sentAt: string;
};

export class BufferVideoPublishError extends Error {
  constructor(message: string, readonly outcomeUnknown: boolean) {
    super(message);
    this.name = 'BufferVideoPublishError';
  }
}

const SINGLE_UPLOAD_LIMIT = 100 * 1024 * 1024;

@Injectable()
export class BufferVideoPublisher {
  constructor(private readonly config: ConfigService) {}

  assertConfigured() {
    if (!this.config.get<string>('BUFFER_API_KEY')?.trim() ||
        !this.config.get<string>('BUFFER_ORGANIZATION_ID')?.trim() ||
        !this.config.get<string>('BUFFER_CHANNEL_ID')?.trim()) {
      throw new ServiceUnavailableException('Thiếu cấu hình Buffer video.');
    }
  }

  async publish(filePath: string, text: string): Promise<BufferVideoPost> {
    this.assertConfigured();
    let assetId: string;
    try {
      assetId = await this.upload(filePath);
    } catch (error) {
      if (error instanceof BufferVideoPublishError) throw error;
      throw new BufferVideoPublishError('Không tải được video lên Buffer.', false);
    }

    let response: Response;
    try {
      response = await fetch(this.config.get<string>('BUFFER_API_URL') || 'https://api.buffer.com', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: this.headers(),
        body: JSON.stringify({ query: this.createPostQuery(assetId, text) }),
      });
    } catch {
      throw new BufferVideoPublishError('Chưa xác định được kết quả gửi video lên kênh.', true);
    }
    if (!response.ok) throw new BufferVideoPublishError('Buffer chưa xác nhận kết quả gửi video.', true);

    let payload: { data?: { createPost?: { __typename?: string; post?: {
      id?: string; status?: string; sentAt?: string; externalLink?: string;
    }; message?: string } }; errors?: unknown[] };
    try {
      payload = await response.json() as typeof payload;
    } catch {
      throw new BufferVideoPublishError('Buffer trả phản hồi không thể đối chiếu.', true);
    }
    const post = payload.data?.createPost?.post;
    const match = post?.externalLink?.match(/^https:\/\/(?:www\.|m\.)?facebook\.com\/(\d+_\d+)\/?(?:\?.*)?$/);
    if (payload.errors?.length || payload.data?.createPost?.__typename !== 'PostActionSuccess' ||
        post?.status !== 'sent' || !post.id || !post.sentAt || !match) {
      throw new BufferVideoPublishError('Buffer chưa trả về bằng chứng bài Facebook đã gửi.', true);
    }
    return { bufferPostId: post.id, facebookPostId: match[1], facebookPostUrl: post.externalLink!, sentAt: post.sentAt };
  }

  private headers() {
    return { Authorization: `Bearer ${this.config.get<string>('BUFFER_API_KEY')!.trim()}`,
      'Content-Type': 'application/json' };
  }

  private createPostQuery(assetId: string, text: string) {
    const channelId = JSON.stringify(this.config.get<string>('BUFFER_CHANNEL_ID')!.trim());
    const body = JSON.stringify(text);
    const videoId = JSON.stringify(assetId);
    return `mutation CreateVideoPost { createPost(input: { channelId: ${channelId}, text: ${body}, mode: shareNow, schedulingType: automatic, assets: [{ video: { id: ${videoId} } }] }) { __typename ... on PostActionSuccess { post { id status sentAt externalLink } } ... on MutationError { message } } }`;
  }

  private async upload(filePath: string): Promise<string> {
    const fileInfo = await stat(filePath);
    if (!fileInfo.isFile() || fileInfo.size <= 0 || fileInfo.size > SINGLE_UPLOAD_LIMIT) {
      throw new BufferVideoPublishError('Video cần là file hợp lệ không vượt quá 100 MiB.', false);
    }
    const bytes = await readFile(filePath);
    const uploadBase = this.config.get<string>('BUFFER_UPLOADS_URL') || 'https://uploads.buffer.com/uploads';
    let created: Response;
    try {
      created = await fetch(uploadBase, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: `Bearer ${this.config.get<string>('BUFFER_API_KEY')!.trim()}`,
          'Tus-Resumable': '1.0.0', 'Upload-Length': String(bytes.length),
          'Upload-Metadata': [
            `filename ${Buffer.from(basename(filePath)).toString('base64')}`,
            `organizationId ${Buffer.from(this.config.get<string>('BUFFER_ORGANIZATION_ID')!.trim()).toString('base64')}`,
          ].join(','),
        },
      });
    } catch {
      throw new BufferVideoPublishError('Không thể khởi tạo upload video Buffer.', false);
    }
    if (created.status !== 201) throw new BufferVideoPublishError('Buffer từ chối khởi tạo upload video.', false);
    const location = created.headers.get('Location');
    if (!location) throw new BufferVideoPublishError('Buffer không trả URL upload.', false);
    const target = new URL(location, uploadBase);
    if (target.origin !== new URL(uploadBase).origin) {
      throw new BufferVideoPublishError('Buffer trả URL upload ngoài host đã cấu hình.', false);
    }

    let uploaded: Response;
    try {
      uploaded = await fetch(target, {
        method: 'PATCH', redirect: 'error', signal: AbortSignal.timeout(90000), body: bytes,
        headers: {
          Authorization: `Bearer ${this.config.get<string>('BUFFER_API_KEY')!.trim()}`,
          'Tus-Resumable': '1.0.0', 'Upload-Offset': '0',
          'Content-Type': 'application/offset+octet-stream',
        },
      });
    } catch {
      throw new BufferVideoPublishError('Upload video Buffer bị gián đoạn.', false);
    }
    if (uploaded.status !== 200) throw new BufferVideoPublishError('Buffer chưa hoàn tất upload video.', false);
    let asset: { id?: string; type?: string; status?: string };
    try {
      asset = await uploaded.json() as typeof asset;
    } catch {
      throw new BufferVideoPublishError('Buffer trả metadata asset không hợp lệ.', false);
    }
    if (!asset.id || asset.type !== 'video' || asset.status !== 'ready') {
      throw new BufferVideoPublishError('Video asset chưa sẵn sàng trong Buffer.', false);
    }
    return asset.id;
  }
}
