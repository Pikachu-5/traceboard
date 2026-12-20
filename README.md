<h1 align="center">
  <img src="docs/traceboard-winter.jpg" alt="Traceboard" width="100%">
</h1>

<p align="center">
  <strong>A shared whiteboard for exploring unfamiliar codebases with AI.</strong><br>
  Built for the WeMakeDevs Winter Hackathon on AWS.
</p>

<p align="center">
  <a href="https://d4i3q6neejv3w.cloudfront.net/demo">Open the demo</a> ·
  <a href="#judge-access">Judge access</a> ·
  <a href="#run-locally-without-aws">Run locally</a> ·
  <a href="#six-ways-to-read-the-code">Canvas views</a> ·
  <a href="#how-aws-fits">AWS architecture</a>
</p>

It’s winter break. The maintainer is offline, and you’ve just inherited a repo. **Where do you start?**

Traceboard turns source files and their relationships into a map. Circle a file, ask a question, and the AI draws its explanation beside your selection. Follow a citation to check the code. When a teammate takes over, give them the lines you checked and the question you still need to answer.

## Judge access

**[Get a judge pass](https://d4i3q6neejv3w.cloudfront.net/judge-pass/)** and choose **Create my demo link**. The portal is public: no account or invitation code is required. Open your personal link in the browser you plan to use and return in that same browser. An unused link expires after one hour.

You’ll explore Traceboard’s own repository and can ask for explanations, drawings and cited handoffs. Each judge session gets 15 AI requests, with 50 shared across guests per day (IST). Source browsing still works after the AI allowance runs out. Voice, private imports and saves require an invited account.

If an organizer sent you a private invitation, you can still open it directly or use the [judge code page](https://d4i3q6neejv3w.cloudfront.net/judge). The hosted demo is scheduled to close on **December 30, 2026 at 13:50 UTC**. Anyone can [run Traceboard locally](#run-locally-without-aws) without AWS or an account.

## Can a failed save leave a file behind?

Try the investigation from the demo. Traceboard is exploring its own source, so you can check every step here on GitHub too.

1. **Find the write.** Open **Dependencies**, circle `cloud.js`, then search **Files** for `PutObjectCommand`. Select the matching line in `server/cloud.js`.
2. **Ask for a drawing.** “Sketch the S3 write and the workflow start in order. Cite both calls.”
3. **Check the answer.** Open the citation. [Line 95](server/cloud.js#L95) waits for the upload to finish before [line 97](server/cloud.js#L97) starts the workflow.
4. **Change the question.** “What if the upload succeeds but the workflow fails?” Open **Handoff**, review the source excerpts and generate a draft. Follow its citations before downloading it.

![Hosted Traceboard canvas showing cloud.js circled in orange, the AI’s S3 write and workflow sketches, and a clickable source citation.](docs/save-path.png)

The handoff points the next engineer to the [catch block](server/cloud.js#L106-L109). It removes a pending request from memory but leaves the S3 object in place. **Does anything else clean it up?** To find out, let the upload succeed in a test environment, force the workflow start to fail, then inspect the bucket.

## Six ways to read the code

| View | When to use it |
| --- | --- |
| **Architecture** | Start with the big picture. See representative files grouped by likely role or folder, then focus on a file and its neighbors. |
| **Flow** | Follow a path across files. Trace links from a starting point or see how two selections connect. |
| **Dependencies** | Inspect one file’s immediate relationships. See what it imports and which files reference it. Dashed links are inferred. |
| **Sequence** | Read a path one step at a time. Each step points to the source line behind the link. |
| **Impact** | Before changing a file, check its direct dependents and the files one more hop away. |
| **Compare** | Preview a proposed change alongside the current source. The original files stay untouched. |

The [views](src/repoViews.js) use the same source index. Flow and Sequence describe a reading path. They can’t prove execution order, and Impact can miss references resolved at runtime.

<details>
<summary><strong>See the Architecture view</strong></summary>

![Architecture view centered on server/index.js with incoming references on the left and outgoing imports on the right.](docs/traceboard.png)

</details>

## Run locally without AWS

From the repository root, use **Node.js 22.14 or newer** and npm.

```sh
npm ci
npm run build
npm start
```

Open [127.0.0.1:4140](http://127.0.0.1:4140). On Windows, use `npm.cmd` if PowerShell blocks the npm script.

With the default settings, Traceboard listens on loopback and opens its own source. Choose **Show me where to start**, explore the map, inspect files and draw on the board. Local answers are labeled as coming from the source index. AI drawings, generated handoffs and live voice need the corresponding AWS services.

To see how the map is built, follow the [file walk](server/import.js#L77-L91) to the [call to `analyze`](server/import.js#L67-L72). To try another codebase, choose a folder, ZIP or public GitHub, GitLab or Bitbucket repository. Traceboard indexes source without running it. Remove secrets before uploading a ZIP because the server receives the whole archive before filtering. [Import formats and limits](docs/CONNECTORS.md)

## How AWS fits

| What happens | Services and responsibilities |
| --- | --- |
| **Open the board** | **Amazon CloudFront** routes HTTPS requests through a private **Application Load Balancer** to **Amazon ECS on AWS Fargate**. The app image comes from **Amazon ECR**. [Hosting stack](infra/stack.mjs) |
| **Sign in** | **Amazon Cognito** handles invited accounts. **Amazon DynamoDB** tracks separate judge sessions and enforces request limits through conditional updates. [Judge access](docs/JUDGE-ACCESS.md) |
| **Ask a question** | The [Strands Agents SDK](docs/STRANDS.md) coordinates a single model call and local checks. **Ergo on Amazon Bedrock** plans the explanation and canvas actions. Traceboard checks citations against the indexed revision before drawing. [Model calls](server/bedrock.js) |
| **Interpret a sketch** | **Amazon Nova 2 Lite** on Bedrock interprets a sketch you choose to send. Drawing on the board alone sends no model request. [Sketch handling](server/bedrock.js#L115-L130) |
| **Talk or listen** | **Amazon Nova 2.5 Sonic** on Bedrock streams a two-way conversation you can interrupt. **Amazon Polly** reads written answers aloud. Turning on the mic stops Polly playback. [Voice controls](docs/VOICE.md) |
| **Save a revision** | **Amazon S3** stores the private snapshot. **AWS Step Functions** sends its metadata to **Amazon SQS**. A worker indexes that metadata in **DynamoDB**. Asking a question doesn’t save a snapshot. [Save and worker](server/cloud.js) |
| **Run the event site** | **AWS CDK** defines the **CloudFormation** stack. **IAM** roles scope service access. **CloudWatch** collects logs and **AWS Budgets** sends cost alerts. **EventBridge Scheduler** requests stack deletion at expiry. [Deployment guide](infra/README.md) |

## Evidence and privacy

- **Demo analytics.** A three-day cookie helps count visiting browsers. The owner can see invitation opens, claims and feature usage. Activity logs omit prompts and source code.
- **Source checks.** A sketch illustrates the answer. Use the linked source lines to verify it. Suggested changes are available for review without modifying the repository. [First-hour guide](docs/FIRST-HOUR.md)
- **Control over context.** Hosted memory is opt-in. Review the selected context before approving a paid request. A handoff stays in the tab until you download it. [Sharing and retention](docs/GOVERNANCE.md)
- **Verification.** Run `npm test` to synthesize the infrastructure locally and run the test suite. Separate browser checks cover [canvas actions](tests/browser/native-model-turns.mjs), [handoffs](tests/browser/intern-handoff.mjs) and [judge entry](tests/browser/judge-entry.mjs) with simulated model responses. Use the [live AWS checklist](docs/LIVE-AWS-CHECKLIST.md) to verify a deployment.

## AI tools I used

- **ChatGPT** helped me work through the product idea, write the requirements and design specifications, and plan the demo.
- **OpenAI Codex** helped me implement the canvas and AWS integrations, write tests, debug deployments, and produce the demo video.
- **Dot** helped me refine the workspace interface and the first-time onboarding flow.
- **ChatGPT image generation** helped create the winter artwork, including the thumbnail and this README’s banner.
- **Amazon Polly** generated the video narration and the prerecorded developer prompts. The app’s spoken replies came from the hosted Polly and Nova 2.5 Sonic sessions.
