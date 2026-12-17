# Private demo deployment notes

Status is local synthesis only. The demo uses Node HTTP and WebSockets with CloudFront VPC origin, an internal ALB and one ECS Fargate task. This substitutes for the proposed Amplify and FastAPI split. One origin serves the UI, API and voice. AWS documents [WebSocket support for CloudFront VPC origins](https://aws.amazon.com/about-aws/whats-new/2026/05/amazon-cloudfront-websockets-vpc-origins/).

Run npm run synth to generate cdk.out/TraceboardDemo.template.json. This does not create AWS resources. The stack is designed for us-east-1. Never use a real email in source or commit deployment artifacts.

## Deployment gates

1. Check that the connected account allows CloudFormation, VPC, ECS, ECR, IAM, Cognito, CloudFront, EventBridge Scheduler, S3, DynamoDB, Step Functions, SQS, CloudWatch, Lambda and Budgets. Check Bedrock authorization and perform a minimal invocation for each model. Catalog visibility is insufficient.
2. Build and verify the Dockerfile and publish the image by digest into a dedicated traceboard-demo ECR repository. The Docker engine was unavailable during local development. CDK's S3 auto-delete helper is an asset that must be published through the CDK deployment flow. A raw template upload alone is insufficient.
3. Set the CloudFormation OwnerEmail parameter to the approved invitation and alert recipient. Use Image for the ECR digest URI and DeleteAtUTC for an absolute UTC timestamp 72 hours from deployment start. Reuse that timestamp across updates. Inspect the change set, including generated IAM permissions and the CloudFormation execution role. The scheduler role can request deletion of this stack only. CloudFormation must retain an execution role capable of deleting its resources.
4. Verify the schedule and monthly account-wide USD 15 actual-cost alert before opening the demo. Alerts are delayed and include other account usage. They do not enforce a cap. The task rejects requests past expiry. Scheduler requests stack deletion. Verify completion and separately remove the dedicated ECR image, demo-only assets and generated log groups. Do not delete shared bootstrap resources.
5. Check unauthenticated denial, invite password reset, private snapshot save and restore, sign out and expired identity. Test a second authorized user for isolation before sharing. Confirm S3 digest integrity, queue redelivery and dead letters. Verify the actual model calls, microphone stop and sketch consent. Do not expose Run until a qualified runner is available.

## Pricing assumptions

The planning range of USD 7–12 for 72 hours assumes low traffic, one Linux x86 task at 0.5 vCPU and 1 GiB, one internal ALB, one task IPv4 address, 100 short US Ergo calls, 20 Nova 2 Lite sketches and 50,000 input plus 50,000 output speech tokens. Unused credits, taxes and other account charges are excluded. Reprice if usage or duration changes.

Sources include [Fargate](https://aws.amazon.com/fargate/pricing/), [ELB](https://aws.amazon.com/elasticloadbalancing/pricing/), [IPv4](https://aws.amazon.com/vpc/pricing/), [Ergo](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html) and [Bedrock](https://aws.amazon.com/bedrock/pricing/). Sonic speech rates from the AWS Price List API at the time of planning were USD 0.003 per 1,000 input tokens and USD 0.012 per 1,000 output tokens.

The stack uses the task role for model access, without long-lived credentials. Snapshot bytes are gzip-compressed in private S3. Only metadata is passed through Step Functions and SQS. The worker indexes private snapshots in DynamoDB. This workflow currently handles saved snapshots only.
