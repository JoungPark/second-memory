# Deploy to AWS with GitHub Actions

Every push to `main` queues an AWS deployment of that commit, including web-only and documentation changes. You can also start a deployment manually from `main`. Both triggers use the same production queue. GitHub Actions builds five Arm64 ZIPs, diffs all stacks, applies pending Memory Service Prisma migrations, and deploys the stacks. A migration failure stops deployment. Vercel handles the web app and mobile releases stay manual. [Deployment workflow](../../.github/workflows/deploy-aws.yml)

## Run a deployment manually

Open **Actions → Deploy AWS backends → Run workflow**, select `main`, and click **Run workflow**. The deployment uses the commit at the tip of `main` when you start the run. The deploy job skips runs from other branches and tags.

## One-time AWS setup

1. Use the existing bootstrapped account in `ap-southeast-2`. In IAM, create or reuse the OpenID Connect provider `https://token.actions.githubusercontent.com` with audience `sts.amazonaws.com`.
2. Create an IAM role for GitHub Actions. Give its federated trust policy the provider ARN, action `sts:AssumeRoleWithWebIdentity`, and two `StringEquals` conditions. Set `token.actions.githubusercontent.com:aud` to `sts.amazonaws.com`. Set `token.actions.githubusercontent.com:sub` to the repository's exact branch subject. With immutable IDs it is `repo:JoungPark@OWNER_ID/second-memory@REPO_ID:ref:refs/heads/main`. The legacy format is `repo:JoungPark/second-memory:ref:refs/heads/main`. The repository API returns the IDs in `owner.id` and `id`.
3. Give the role permission to call `sts:AssumeRole` on the three CDK bootstrap roles below, substituting the target account ID. CDK uses the file-publishing role for ZIP assets, the lookup role for diff, and the deploy role for CloudFormation.

   ```text
   arn:aws:iam::<account-id>:role/cdk-hnb659fds-file-publishing-role-<account-id>-ap-southeast-2
   arn:aws:iam::<account-id>:role/cdk-hnb659fds-lookup-role-<account-id>-ap-southeast-2
   arn:aws:iam::<account-id>:role/cdk-hnb659fds-deploy-role-<account-id>-ap-southeast-2
   ```

4. Grant the GitHub Actions role `ssm:GetParameter` on the exact parameter ARN for `DATABASE_URL_PARAMETER_NAME`. If the parameter uses a customer-managed KMS key, grant `kms:Decrypt` on that key and scope it with `kms:EncryptionContext:PARAMETER_ARN` set to the same parameter ARN. Allow the role to decrypt under the key policy. [SecureString permissions](https://docs.aws.amazon.com/systems-manager/latest/userguide/secure-string-parameter-kms-encryption.html)

See GitHub's guide for the provider setup, IAM trust conditions, and supported subject formats. [Configuring OpenID Connect in Amazon Web Services](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)

## GitHub repository settings

Under **Settings → Secrets and variables → Actions**, add the following repository variables from the active deployment configuration. [CDK settings](.env.example)

| Purpose      | Variable names                                                                                                                                                                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS target   | `AWS_DEPLOY_ROLE_ARN`, `AWS_ACCOUNT`, `AWS_REGION`                                                                                                                                                                                                                                        |
| Shared       | `CORS_ORIGINS`, `FIREBASE_PROJECT_ID`, `DATABASE_URL_PARAMETER_NAME`                                                                                                                                                                                                                      |
| Memory       | `EMBEDDING_BASE_URL`, `EMBEDDING_MODEL`, `EMBEDDING_API_KEY_PARAMETER_NAME`                                                                                                                                                                                                               |
| Ask          | `ASK_OPENAI_BASE_URL`, `ASK_OPENAI_MODEL`, `ASK_OPENAI_API_KEY_PARAMETER_NAME`                                                                                                                                                                                                            |
| Integrations | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME`, `GOOGLE_OAUTH_REDIRECT_URI`, `WEB_CONNECTIONS_RETURN_URL`, `INTEGRATION_LLM_BASE_URL`, `INTEGRATION_LLM_MODEL`, `INTEGRATION_LLM_API_KEY_PARAMETER_NAME`, `INTEGRATION_LLM_TIMEOUT_MS`                             |
| OAuth        | `OAUTH_ISSUER_URL`, `OAUTH_CONSENT_URL`                                                                                                                                                                                                                                                   |
| MCP          | `MCP_RESOURCE_URL`                                                                                                                                                                                                                                                                        |
| Credits      | `NOTE_DAILY_CREDIT_LIMIT` (default 100), `ASK_DAILY_CREDIT_LIMIT` (default 10)                                                                                                                                                                                                            |
| Optional     | `ALARM_TOPIC_ARN`, `SSM_PARAMETER_KMS_KEY_ARN`, `ASK_SSM_PARAMETER_KMS_KEY_ARN`, `INTEGRATIONS_SSM_PARAMETER_KMS_KEY_ARN`, `INTEGRATION_LLM_SSM_PARAMETER_KMS_KEY_ARN`, `INTEGRATION_LLM_TIMEOUT_MS`, `CALENDAR_SYNC_PAST_DAYS`, `CALENDAR_SYNC_FUTURE_DAYS`, `CALENDAR_SYNC_BATCH_LIMIT` |

Add the contents of the production database CA PEM file as the multiline repository secret `DATABASE_CA_PEM`. The workflow restores it before building Memory. The database URL, provider API keys, and Google OAuth client secret stay in the SSM SecureStrings identified by the five parameter names.

The migration step uses the Memory Service Docker build image, which already contains Prisma and its engines. It reuses the database URL from SSM and mounts the same CA to verify PostgreSQL TLS. Before the first run, confirm the GitHub runner can reach PostgreSQL and the login in the URL can apply the pending schema changes.

## Monitor deployments

In **Actions → Deploy AWS backends**, open the run for the commit you deployed. To retry a transient failure, use **Re-run failed jobs** on the current `main` commit. Rerunning an older run would deploy its original commit.
