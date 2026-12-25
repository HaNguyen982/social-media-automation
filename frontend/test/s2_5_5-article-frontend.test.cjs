const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');
const read = path => readFileSync(join(root, path), 'utf8');

test('Generator uses the article-with-image Backend contract and exposes no video or WF01 action', () => {
  const page = read('src/app/generator/page.tsx');
  const service = read('src/services/contents.service.ts');
  assert.match(page, /contentsService\.generateArticle\(input\)/);
  assert.match(page, /RAG tự động theo chủ đề/);
  assert.match(page, /STANDARD/);
  assert.match(page, /Advanced có thể bị giới hạn/);
  assert.match(page, /Không tự gửi lại/);
  assert.match(page, /dark:text-rose-100/);
  assert.match(page, /MvpApiError/);
  assert.doesNotMatch(page, /api\/workflows\/wf01\/trigger/);
  assert.match(service, /contents\/generate-article/);
  assert.match(service, /Tạo bài bằng AI cần kết nối Backend thật/);
});

test('Knowledge UI exposes authenticated indexing and safe status metadata', () => {
  const page = read('src/app/knowledge/page.tsx');
  assert.match(page, /knowledge\/\$\{row\._id\}\/index/);
  assert.match(page, /Lập chỉ mục embedding/);
  assert.match(page, /indexStatus/);
  assert.match(page, /dimensions/);
  assert.doesNotMatch(page, /embedding\.vector/);
});

test('article and image proxy require admin auth and keep x-api-key server-side', () => {
  const proxy = read('src/app/api/articles/[id]/image/route.ts');
  const serverClient = read('src/lib/server-api-client.ts');
  assert.match(proxy, /validateAdminAuth\(request\)/);
  assert.match(proxy, /getInternalApiKey\(\)/);
  assert.match(proxy, /x-api-key/);
  assert.match(proxy, /image\/jpeg/);
  assert.match(proxy, /image\/png/);
  assert.match(proxy, /private, no-store/);
  assert.match(proxy, /nosniff/);
  assert.match(serverClient, /process\.env\.INTERNAL_API_KEY/);
  assert.doesNotMatch(proxy, /NEXT_PUBLIC_.*API_KEY/);
});

test('optional image and provenance types preserve legacy content records', () => {
  const types = read('src/types/content.ts');
  assert.match(types, /generatedImage\?: GeneratedImageMetadata/);
  assert.match(types, /generationMetadata\?: ContentGenerationMetadata/);
  assert.match(types, /similarity\?: number/);
  assert.match(types, /imageUrl\?: string/);
});

test('Posts keeps editorial controls and renders image or legacy fallback', () => {
  const posts = read('src/components/posts/posts-manager.tsx');
  assert.match(posts, /api\/articles\/\$\{encodeURIComponent\(post\._id\)\}\/image/);
  assert.match(posts, /chưa có ảnh đính kèm/);
  assert.match(posts, /Không tải được ảnh đính kèm/);
  assert.match(posts, /executeApprove\(confirmAction\.post\._id\)/);
  assert.match(posts, /MedicalVerificationPanel/);
});
