# hop

**A serverless URL shortener with click analytics, on AWS.** Paste a long URL to get a short one, then see how many people clicked it, when, from which sites and on which devices.

**Dashboard: https://markyangl.github.io/hop/**

```
Lambda (Node.js 22, TypeScript) · API Gateway HTTP API · DynamoDB · SQS · CloudWatch · SNS
Terraform · GitHub Actions with OIDC · React + Vite
```

## Architecture

```
                      ┌──────────────────────────┐
             ┌──────► │ λ create · stats · remove│ ──────────────┐
             │        └──────────────────────────┘               ▼
 Browser ──► API Gateway                                   ┌───────────┐
 (HTTP API,  │        ┌──────────────────────────┐ GetItem │ DynamoDB  │
  throttled) └──────► │ λ redirect               │ ──────► │ one table │
                      └────────────┬─────────────┘         └───────────┘
                                   │ SendMessage (async)         ▲
                                   ▼                             │ ADD counters
                      ┌──────────────────────────┐   batch  ┌────┴──────┐
                      │ SQS clicks (+ DLQ)       │ ───────► │ λ clicks  │
                      └──────────────────────────┘   ≤100   └───────────┘
```

| Route | Function | What it does |
|---|---|---|
| `POST /api/links` | create | Validates the URL, applies a per-visitor daily limit, writes the link with a conditional put |
| `GET /{code}` | redirect | One `GetItem`, one SQS message, `302` |
| `GET /api/links/{code}/stats` | stats | One `Query` returns the link and every counter |
| `DELETE /api/links/{code}` | remove | Deletes the link, then its counters in batches |
| SQS | clicks | Aggregates up to 100 clicks in memory, then writes a few atomic counters |

## Design decisions

**The redirect path does as little as possible.** A visit costs one DynamoDB read and one SQS message. Analytics run asynchronously. If SQS fails, the error is logged and the visitor is still redirected; only that one click is lost.

**302, not 301.** Browsers cache a 301 indefinitely, so returning visitors would never reach the shortener again. Clicks would go uncounted, and expired or deleted links would keep working for anyone who had visited them before.

**Random codes, conditional writes.** Codes are 7 random base-62 characters from `crypto.randomInt`, which is uniform with no modulo bias. That gives 62⁷ ≈ 3.5 × 10¹², so even with 10 million links a new code collides with probability around 3 × 10⁻⁶. Every write uses `attribute_not_exists(PK)`, so a collision is detected and retried, never overwritten. Sequential IDs were rejected because they reveal volume and can be enumerated.

**Single-table DynamoDB.** A link and all its counters share one partition key:

| PK | SK | Attributes |
|---|---|---|
| `L#aB3dE9x` | `META` | url, createdAt, expiresAt, tokenHash, clicks, lastClickAt, ttl |
| `L#aB3dE9x` | `D#2026-12-08` | n (clicks that day, UTC) |
| `L#aB3dE9x` | `R#linkedin.com` | n (by referring site) |
| `L#aB3dE9x` | `V#mobile` | n (by device class) |
| `IP#<sha256>` | `Q#2026-12-08` | n, ttl (rate limit) |

Stats are one `Query`. Counters use atomic `ADD`, so concurrent writers never lose updates. DynamoDB TTL deletes expired links, 30 days after expiry so their owners can still see final stats, and stale rate-limit rows.

**Batching absorbs bursts.** The clicks consumer receives up to 100 messages, or whatever arrived within 5 seconds, and aggregates them in memory. 100 clicks on one link become 4 writes instead of 400. Concurrency is capped at 2, which limits contention on hot counters.

**At-least-once, stated honestly.** If a counter write fails, the batch is retried, and counters already written in that batch can be counted twice. That is acceptable for analytics. After 3 failures the batch goes to a dead-letter queue and triggers an alarm. The link total is written first, and breakdown counters are written only for links that still exist, so a delete racing with queued clicks leaves no orphaned rows.

**No accounts, no stored secrets.** Creating a link returns a random 192-bit manage token, shown once and kept in the creator's browser. Only its SHA-256 hash is stored and it is compared in constant time. Stats and delete answer `404` for both "no such link" and "wrong token", so tokens cannot be used to probe which links exist.

**Abuse limits at two levels.** API Gateway throttles the whole API (20 rps steady, burst 40), which bounds cost. Each visitor can create 50 links a day, counted by a hash of their IP; raw IPs are never stored. Destinations must be http(s), cannot contain credentials, and cannot point at private, link-local or metadata addresses (`10/8`, `192.168/16`, `169.254.169.254`, `::1` and others) or back at the shortener itself.

**Least privilege.** Each function has its own IAM role. The redirect role can call `dynamodb:GetItem` on one table and `sqs:SendMessage` on one queue, and nothing else.

**No AWS keys in GitHub.** GitHub Actions exchanges its OIDC token for short-lived credentials. The trust policy accepts only `repo:MARKYangL/hop:ref:refs/heads/main`. The deploy role can only manage resources named `hop-*`, and an explicit deny stops it from modifying itself.

**Observability.** A CloudWatch dashboard shows traffic, errors, redirect p50 and p99, and the click pipeline. Alarms cover API 5xx, errors in each function, redirect p99 above 500 ms, queue backlog and dead letters, all sent to email through SNS. An account-wide budget emails at 80% of $5 actual spend and at 100% forecast. Functions log structured JSON with 14-day retention.

## Cost

At portfolio traffic this effectively runs free. Lambda and SQS have permanent free tiers of 1M requests a month. API Gateway HTTP APIs cost $1 per million requests. On-demand DynamoDB charges per request and costs nothing when idle. The setup uses 9 alarms, inside CloudWatch's free 10, and one dashboard, inside the free 3. Everything is pay-per-use, so idle cost is close to zero.

## Repository

```
backend/   TypeScript Lambda handlers, bundled per function with esbuild
  src/lib/       codes, URL validation, tokens, visitor facts, DynamoDB client
  src/handlers/  create · redirect · stats · remove · clicks
  test/          55 unit tests (Vitest + aws-sdk-client-mock)
web/       React dashboard (Vite). Runs against an in-browser demo backend when no API is configured.
infra/     Terraform for everything, plus bootstrap.yaml (one-time CloudFormation)
.github/   ci: typecheck, tests, build, terraform fmt/validate, cfn-lint
           deploy: terraform apply, then build and publish the dashboard to GitHub Pages
```

## Deploying your own

1. **Bootstrap (once).** In the AWS console, open CloudFormation, choose **Create stack**, upload `infra/bootstrap.yaml` and set `GitHubRepo` to your `owner/repo`. This creates the Terraform state bucket, the GitHub OIDC provider and the deploy role. If your account already has the GitHub OIDC provider, set `CreateOIDCProvider` to `false`.
2. **Connect GitHub.** In the repository settings under **Secrets and variables → Actions**:
   - Variables: `AWS_ROLE_ARN` and `TF_STATE_BUCKET` (from the stack outputs), plus optionally `AWS_REGION` (default `us-west-2`).
   - Secret, optional: `ALERT_EMAIL` for alarms and the budget. AWS sends a confirmation email first.
3. **Pages.** Under **Settings → Pages**, set the source to **GitHub Actions**.
4. Push to `main`, or run the **deploy** workflow by hand.

To use a custom short domain, set the Terraform variables `custom_domain` and `certificate_arn` (an ACM certificate in the same region), then point a CNAME at the `custom_domain_target` output.

To remove everything, run `terraform -chdir=infra destroy`, then delete the bootstrap stack. The state bucket is retained on purpose.

## Local development

```bash
npm install
npm test              # backend + web unit tests
npm run dev -w web    # dashboard at http://localhost:5173, using the demo backend
```

---

## 中文简介

hop 是一个部署在 AWS 上的无服务器短链接服务，带点击统计：可以看到每个链接被点击了多少次、在哪天、来自哪些网站、用的什么设备。

技术要点：
- 跳转只需一次 DynamoDB 读取和一条 SQS 消息。统计通过队列异步批量聚合，不影响跳转速度。
- DynamoDB 单表设计：查统计只需一次 Query，原子计数器保证并发时不丢数据，TTL 自动清理过期数据。
- 随机短码配合条件写入，冲突时自动重试，绝不覆盖已有链接。
- 每个 Lambda 都有独立的最小权限 IAM 角色。
- 全部资源由 Terraform 管理；GitHub Actions 通过 OIDC 部署，不保存任何 AWS 密钥。
- 配有 CloudWatch 仪表盘、告警和费用预算。

## License

MIT © 2026 Yang Li
