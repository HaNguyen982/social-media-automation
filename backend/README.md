<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

To add it to this project, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It installs `@nestjs/observe`, wires it into `AppModule` and `main.ts`, and writes the app key and secret into `.env`, which every `nest start` script (`start`, `start:dev`, `start:debug`) then loads. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Gemini text generation reads `GEMINI_API_KEY` from the environment. Non-secret overrides are `GEMINI_STANDARD_MODEL` (default `gemini-3.5-flash-lite`), `GEMINI_ADVANCED_MODEL` (default `gemini-3.8-flash`) and `GEMINI_TIMEOUT_MS` (default `30000`). Secret values belong in a secret manager or local environment file, not this README.

Or do it by hand:

```bash
$ npm install @nestjs/observe
```

Then follow the [setup guide](https://docs.nestjs.com/observability/sdk) - it takes a single import and an app key.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
# Retrieval MVP (S2.3)

Knowledge records can be explicitly indexed with `POST /api/knowledge/:id/index` after their sources have been verified. Retrieval is available at `POST /api/knowledge/retrieve` with `{ "query": "...", "topK": 3 }`; `topK` is optional and capped at 3. Both endpoints use the existing internal API key guard.

Gemini embeddings use `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL` (default `gemini-embedding-2`) and `GEMINI_EMBEDDING_TIMEOUT_MS` (default `30000`). Runtime acceptance confirmed 3072 dimensions and `RAG_SIMILARITY_THRESHOLD=0.75`. Retrieval considers at most 100 eligible records in ascending MongoDB `_id` order and returns `corpusLimit.applied` when more eligible records exist. Runtime retrieval acceptance covered only two indexed entries; see the root `TEST_PLAN.md` for scores and limitations.

## FLUX image generation (S2.4)

The exported `IMAGE_GENERATION_PROVIDER` uses Cloudflare Workers AI with `@cf/black-forest-labs/flux-1-schnell`. Configure `CLOUDFLARE_ACCOUNT_ID=<account-id>` and `CLOUDFLARE_API_TOKEN=<set-in-secret-manager>`. Optional overrides are `CLOUDFLARE_IMAGE_MODEL=<model-id>` (default `@cf/black-forest-labs/flux-1-schnell`) and `CLOUDFLARE_IMAGE_TIMEOUT_MS=<milliseconds>` (default `120000`). The provider sends only `{ "prompt": "..." }`, makes no automatic retries, and persists nothing itself. It accepts Cloudflare's JSON `result.image` base64 response and binary PNG/JPEG responses, validates signatures and structure, caps payloads at 10 MiB and dimensions at 16 megapixels. Structural validation does not perform full image decoding.

## Article with generated image (S2.5)

`POST /api/contents/generate-article` is protected by the internal API key guard (`x-api-key`). Request JSON is `{ "topic": "...", "tier": "STANDARD|ADVANCED", "instructions": "...", "knowledgeIds": ["<MongoId>"], "visualDescription": "..." }`; `topic` is required, the other fields are optional, and `knowledgeIds` is limited to three verified records. Without IDs it uses verified semantic retrieval with `topK=3` and the configured `RAG_SIMILARITY_THRESHOLD`. If verified grounding is unavailable, generation stops before contacting Gemini or FLUX. After Gemini returns validated article fields, exactly one FLUX image is generated. The result is one `PENDING_REVIEW` article with `requiresHumanReview: true`; no editorial or medical approval is created. Content creation rechecks selected knowledge revisions and source verification.

Successful JSON response includes the normal content response fields, `contentRevision`, `publishingEligibility`, and `imageUrl` (for example `/api/contents/<id>/image`). `generatedImage` contains only relative `storageKey`, MIME type, byte size, width/height, SHA-256, provider/model and generation timestamp. `generationMetadata` contains text provider/model/tier/available usage, image provider/model/MIME/timestamp, and grounding IDs/revisions/source URLs plus RAG similarity when available. Buffers/base64 are never stored in MongoDB.

`GET /api/contents/:id/image` requires the same `x-api-key`. It verifies a relative server-generated storage key, regular-file/no-symlink conditions, byte size and SHA-256 before returning bytes with the stored JPEG/PNG Content-Type, `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`. Image writes use a unique key, a mode-0600 temporary file and atomic same-directory link; the `articles` directory is mode 0700. A definitive pre-write or Mongo validation/duplicate rejection removes the file. An ambiguous database outcome retains it, so an orphan artifact may require later reconciliation.

Runtime acceptance: Standard (`gemini-3.5-flash-lite`) article generation and Cloudflare FLUX.1 Schnell image generation passed. Advanced (`gemini-3.8-flash`) is BLOCKED after an earlier HTTP 503 and latest runtime timeout; upstream cause is unconfirmed, and there is no automatic retry or fallback. The successful article preceded the final threshold adjustment, so it is not evidence of end-to-end generation at 0.75. WF04 was imported but not activated for testing; no real publishing occurred. The accepted article remains `PENDING_REVIEW`, with medical status unverified.
