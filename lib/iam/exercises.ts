/**
 * Learn IAM practice tasks. Plain strings (no JSX, no imports) so scripts/check-iam-unit.mjs can
 * read them: every starter must fail the checker and every solution must pass.
 * `brief` and `goal` support `inline code` in backticks.
 */
export type IamExercise = {
  brief: string;
  goal: string;
  problemCode: string;
  solutionCode: string;
};

const header = (commands: string, extra = "") => `// @ts-nocheck
import { IAMClient, ${commands} } from "@aws-sdk/client-iam";${extra}

const client = new IAMClient({ region: "ap-south-1" });
`;

const TABLE = "arn:aws:dynamodb:ap-south-1:111122223333:table/alola-pokedex";

export const iamExercises: Record<string, IamExercise> = {
  "quest-1": {
    brief:
      "The Pokédex readers need a policy that lets them fetch and query the `alola-pokedex` table. This document names an action without its service and points at a table name instead of an ARN — IAM rejects both — and it has no `Version`, which IAM quietly misreads. Fix the document so it is well-formed and grants only reads on that one table.",
    goal: "A valid policy: `Version: \"2012-10-17\"`, `dynamodb:GetItem` and `dynamodb:Query`, on the table's ARN.",
    problemCode: `${header("CreatePolicyCommand")}
const policy = {
  // ⬇️ No Version — policy variables and newer features silently misbehave.
  Statement: [
    {
      Sid: "ReadPokedex",
      Effect: "Allow",
      // ⬇️ Which service's GetItem?
      Action: "GetItem",
      // ⬇️ A table name is not a resource ARN.
      Resource: "alola-pokedex",
    },
  ],
};

async function createReaderPolicy() {
  const { Policy } = await client.send(
    new CreatePolicyCommand({
      PolicyName: "PokedexTableRead",
      PolicyDocument: JSON.stringify(policy),
    })
  );
  console.log("Created", Policy.Arn);
}`,
    solutionCode: `${header("CreatePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "ReadPokedex",
      Effect: "Allow",
      Action: ["dynamodb:GetItem", "dynamodb:Query"],
      Resource: "${TABLE}",
    },
  ],
};

async function createReaderPolicy() {
  const { Policy } = await client.send(
    new CreatePolicyCommand({
      PolicyName: "PokedexTableRead",
      PolicyDocument: JSON.stringify(policy),
    })
  );
  console.log("Created", Policy.Arn);
}`,
  },

  "quest-2": {
    brief:
      "A teammate set up credentials for the Pokédex API's Lambda function by creating an IAM user and an access key to paste into its environment variables. Replace that with a role the Lambda service can assume: no keys to store, credentials that rotate on their own.",
    goal: "Create `PokedexApiRole` with `CreateRoleCommand` and a trust policy that allows `sts:AssumeRole` for `lambda.amazonaws.com`.",
    problemCode: `${header("CreateUserCommand, CreateAccessKeyCommand, CreateRoleCommand")}
async function createFunctionIdentity() {
  // ⬇️ A user with an access key: a long-term secret the function has to carry around.
  await client.send(new CreateUserCommand({ UserName: "pokedex-api" }));
  const { AccessKey } = await client.send(new CreateAccessKeyCommand({ UserName: "pokedex-api" }));
  console.log("Paste into the Lambda env:", AccessKey.AccessKeyId);

  // ⬇️ Replace all of the above with a role that trusts the Lambda service.
}`,
    solutionCode: `${header("CreateRoleCommand")}
const trustPolicy = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Service: "lambda.amazonaws.com" },
      Action: "sts:AssumeRole",
    },
  ],
};

async function createFunctionIdentity() {
  const { Role } = await client.send(
    new CreateRoleCommand({
      RoleName: "PokedexApiRole",
      Description: "Execution role for the Pokédex API function",
      AssumeRolePolicyDocument: JSON.stringify(trustPolicy),
    })
  );
  console.log("Lambda will assume", Role.Arn);
}`,
  },

  "quest-3": {
    brief:
      "The API function makes four calls: `GetItem`, `PutItem` and `Query` on `alola-pokedex`, and `Query` on its `by-type` index. Its role currently has `dynamodb:*` on `*` — every action on every table in the account. Cut the policy down to exactly those calls on exactly those resources.",
    goal: "Only `dynamodb:GetItem`, `dynamodb:PutItem` and `dynamodb:Query`, on the table ARN and `table/alola-pokedex/index/*`.",
    problemCode: `${header("PutRolePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "PokedexAccess",
      Effect: "Allow",
      // ⬇️ Every DynamoDB action, including DeleteTable…
      Action: "dynamodb:*",
      // ⬇️ …on every table, including trainer-secrets.
      Resource: "*",
    },
  ],
};

async function grantTableAccess() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "PokedexApiRole",
      PolicyName: "PokedexTableAccess",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
    solutionCode: `${header("PutRolePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "PokedexAccess",
      Effect: "Allow",
      Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
      Resource: [
        "${TABLE}",
        "${TABLE}/index/*",
      ],
    },
  ],
};

async function grantTableAccess() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "PokedexApiRole",
      PolicyName: "PokedexTableAccess",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
  },

  "quest-4": {
    brief:
      "The media function needs to read, write and list sprites in `alola-pokedex-media`, but it must never delete one — even though its first statement grants `s3:*`. Someone added a Deny, yet a test delete still succeeded. Work out why the Deny never matched, and fix it.",
    goal: "Keep the Allow; make the Deny match `s3:DeleteObject` and `s3:DeleteObjectVersion` on the bucket's objects (`arn:aws:s3:::alola-pokedex-media/*`).",
    problemCode: `${header("PutRolePolicyCommand")}
const bucketArn = "arn:aws:s3:::alola-pokedex-media";

const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "MediaReadWrite",
      Effect: "Allow",
      Action: "s3:*",
      Resource: [bucketArn, \`\${bucketArn}/*\`],
    },
    {
      Sid: "NeverDelete",
      Effect: "Deny",
      Action: "s3:DeleteObject",
      // ⬇️ This is the bucket's ARN. Which ARN does a DeleteObject request carry?
      Resource: bucketArn,
    },
  ],
};

async function lockMediaRole() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "PokedexMediaRole",
      PolicyName: "MediaAccess",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
    solutionCode: `${header("PutRolePolicyCommand")}
const bucketArn = "arn:aws:s3:::alola-pokedex-media";

const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "MediaReadWrite",
      Effect: "Allow",
      Action: "s3:*",
      Resource: [bucketArn, \`\${bucketArn}/*\`],
    },
    {
      Sid: "NeverDelete",
      Effect: "Deny",
      Action: ["s3:DeleteObject", "s3:DeleteObjectVersion"],
      Resource: \`\${bucketArn}/*\`,
    },
  ],
};

async function lockMediaRole() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "PokedexMediaRole",
      PolicyName: "MediaAccess",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
  },

  "quest-5": {
    brief:
      "Trainers sign in through Amazon Cognito and the mobile app assumes `TrainerAppRole`. Every trainer's box lives in the same table, keyed by their Cognito identity. The app loads a box in batches. Right now any trainer can `Query` any partition key — Hau just read Lillie's box. Add a condition so each trainer can only touch items whose partition key is their own identity.",
    goal: "Hau can read and update his own items; a request for Lillie's key from Hau's session is denied; a batch that mixes the two is denied.",
    problemCode: `${header("PutRolePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "OwnBoxOnly",
      Effect: "Allow",
      Action: ["dynamodb:GetItem", "dynamodb:BatchGetItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      Resource: "${TABLE}",
      // ⬇️ No condition: every trainer can read every box.

    },
  ],
};

async function limitTrainers() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "TrainerAppRole",
      PolicyName: "OwnBoxOnly",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
    solutionCode: `${header("PutRolePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "OwnBoxOnly",
      Effect: "Allow",
      Action: ["dynamodb:GetItem", "dynamodb:BatchGetItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      Resource: "${TABLE}",
      Condition: {
        "ForAllValues:StringEquals": {
          "dynamodb:LeadingKeys": ["\${cognito-identity.amazonaws.com:sub}"],
        },
      },
    },
  ],
};

async function limitTrainers() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "TrainerAppRole",
      PolicyName: "OwnBoxOnly",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
  },

  "quest-6": {
    brief:
      "Six Pokédex functions carry the same inline policy, and three of the copies have already drifted. A teammate's shortcut was to attach `AmazonDynamoDBFullAccess` to each role — an AWS managed policy that reaches every table in every Region. Create one customer managed policy scoped to the Pokédex table instead, and attach that by ARN.",
    goal: "`CreatePolicyCommand` for `PokedexTableReadWrite` (reads and writes on the table only), then `AttachRolePolicyCommand` with its ARN `arn:aws:iam::111122223333:policy/PokedexTableReadWrite`.",
    problemCode: `${header("AttachRolePolicyCommand, CreatePolicyCommand")}
async function shareTablePolicy() {
  // ⬇️ Create a customer managed policy here, scoped to alola-pokedex.

  await client.send(
    new AttachRolePolicyCommand({
      RoleName: "PokedexApiRole",
      // ⬇️ Every DynamoDB action on every table, for every customer who attaches it.
      PolicyArn: "arn:aws:iam::aws:policy/AmazonDynamoDBFullAccess",
    })
  );
}`,
    solutionCode: `${header("AttachRolePolicyCommand, CreatePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "PokedexReadWrite",
      Effect: "Allow",
      Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query", "dynamodb:BatchWriteItem"],
      Resource: ["${TABLE}", "${TABLE}/index/*"],
    },
  ],
};

async function shareTablePolicy() {
  const { Policy } = await client.send(
    new CreatePolicyCommand({
      PolicyName: "PokedexTableReadWrite",
      PolicyDocument: JSON.stringify(policy),
    })
  );

  await client.send(
    new AttachRolePolicyCommand({
      RoleName: "PokedexApiRole",
      PolicyArn: "arn:aws:iam::111122223333:policy/PokedexTableReadWrite",
    })
  );
  console.log("Attached", Policy.Arn);
}`,
  },

  "quest-7": {
    brief:
      "The Aether Foundation (account `444455556666`) runs an ingest tool, under its `PokedexIngest` role, that pulls Pokédex data from many labs. It assumes `AetherResearchRole` in your account. The trust policy below lets anyone assume it — and even once it names Aether, any lab could ask Aether's tool to read your table. Trust Aether's account (or that role) only, and require the external ID you agreed on: `aether-pokedex-2026`.",
    goal: "Aether's `PokedexIngest` role can assume the role only when it presents `aether-pokedex-2026`; any other account, and Aether without the ID, gets AccessDenied.",
    problemCode: `${header("UpdateAssumeRolePolicyCommand")}
const trustPolicy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "AetherIngest",
      Effect: "Allow",
      // ⬇️ "*" is every AWS account in the world.
      Principal: { AWS: "*" },
      Action: "sts:AssumeRole",
      // ⬇️ Add the external ID condition.

    },
  ],
};

async function trustAether() {
  await client.send(
    new UpdateAssumeRolePolicyCommand({
      RoleName: "AetherResearchRole",
      PolicyDocument: JSON.stringify(trustPolicy),
    })
  );
}`,
    solutionCode: `${header("UpdateAssumeRolePolicyCommand")}
const trustPolicy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "AetherIngest",
      Effect: "Allow",
      Principal: { AWS: "arn:aws:iam::444455556666:root" },
      Action: "sts:AssumeRole",
      Condition: {
        StringEquals: { "sts:ExternalId": "aether-pokedex-2026" },
      },
    },
  ],
};

async function trustAether() {
  await client.send(
    new UpdateAssumeRolePolicyCommand({
      RoleName: "AetherResearchRole",
      PolicyDocument: JSON.stringify(trustPolicy),
    })
  );
}`,
  },

  "quest-8": {
    brief:
      "A nightly audit job assumes `PokedexAuditRole` to count entries with a Scan and spot-check a few by Query. The role's maximum session duration is one hour, but this code asks for twelve — STS rejects it. The role can also write, which the audit never needs. Ask for a duration the role allows, and pass a session policy that leaves only reads.",
    goal: "`DurationSeconds: 3600`, a descriptive `RoleSessionName`, and `Policy: JSON.stringify(readOnly)` allowing only `dynamodb:Scan` and `dynamodb:Query`.",
    problemCode: `// @ts-nocheck
import { STSClient, AssumeRoleCommand } from "@aws-sdk/client-sts";

const sts = new STSClient({ region: "ap-south-1" });

async function auditSession() {
  const { Credentials } = await sts.send(
    new AssumeRoleCommand({
      RoleArn: "arn:aws:iam::111122223333:role/PokedexAuditRole",
      RoleSessionName: "nightly-audit",
      // ⬇️ The role's MaxSessionDuration is 3600.
      DurationSeconds: 43200,
      // ⬇️ Scope the session down to reads only.

    })
  );
  return Credentials;
}`,
    solutionCode: `// @ts-nocheck
import { STSClient, AssumeRoleCommand } from "@aws-sdk/client-sts";

const sts = new STSClient({ region: "ap-south-1" });

const readOnly = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Action: ["dynamodb:Scan", "dynamodb:Query"],
      Resource: "${TABLE}",
    },
  ],
};

async function auditSession() {
  const { Credentials } = await sts.send(
    new AssumeRoleCommand({
      RoleArn: "arn:aws:iam::111122223333:role/PokedexAuditRole",
      RoleSessionName: "nightly-audit",
      DurationSeconds: 3600,
      Policy: JSON.stringify(readOnly),
    })
  );
  return Credentials;
}`,
  },

  "quest-9": {
    brief:
      "GitHub Actions deploys the Pokédex backend. Instead of an access key in repository secrets, the workflow presents an OIDC token and assumes `PokedexDeployRole`. This trust policy checks the audience but not the subject, so a workflow in *any* GitHub repository can assume the role. Pin it to `alola-pokedex/backend` on `main`.",
    goal: "A token from `alola-pokedex/backend` on `main` is accepted; tokens from any other repository, and tokens minted for another audience, are refused.",
    problemCode: `${header("CreateRoleCommand")}
const providerArn = "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com";

const trustPolicy = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Federated: providerArn },
      Action: "sts:AssumeRoleWithWebIdentity",
      Condition: {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        },
        // ⬇️ Which repository and branch may use this role?

      },
    },
  ],
};

async function createDeployRole() {
  await client.send(
    new CreateRoleCommand({
      RoleName: "PokedexDeployRole",
      AssumeRolePolicyDocument: JSON.stringify(trustPolicy),
    })
  );
}`,
    solutionCode: `${header("CreateRoleCommand")}
const providerArn = "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com";

const trustPolicy = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Federated: providerArn },
      Action: "sts:AssumeRoleWithWebIdentity",
      Condition: {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        },
        StringLike: {
          "token.actions.githubusercontent.com:sub": "repo:alola-pokedex/backend:ref:refs/heads/main",
        },
      },
    },
  ],
};

async function createDeployRole() {
  await client.send(
    new CreateRoleCommand({
      RoleName: "PokedexDeployRole",
      AssumeRolePolicyDocument: JSON.stringify(trustPolicy),
    })
  );
}`,
  },

  "quest-10": {
    brief:
      "Developers should create the execution roles for their own `pokedex-*` functions without filing a ticket. This policy lets them — and lets them create a role with `AdministratorAccess` and pass it to a Lambda. Require that every role they create or change carries the team's permissions boundary, and don't let them remove it.",
    goal: "Developers can create and configure `pokedex-*` roles only when the request sets the `PokedexDeveloperBoundary` boundary, can still pass those roles to Lambda, and can never remove the boundary.",
    problemCode: `${header("PutRolePolicyCommand")}
const boundaryArn = "arn:aws:iam::111122223333:policy/PokedexDeveloperBoundary";
const teamRoles = "arn:aws:iam::111122223333:role/pokedex-*";

const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "ManageTeamRoles",
      Effect: "Allow",
      Action: [
        "iam:CreateRole",
        "iam:PutRolePolicy",
        "iam:AttachRolePolicy",
        // ⬇️ A developer could create a bounded role, then strip the boundary.
        "iam:DeleteRolePermissionsBoundary",
      ],
      Resource: teamRoles,
      // ⬇️ Nothing requires the boundary to be set.

    },
    {
      Sid: "PassTeamRoles",
      Effect: "Allow",
      Action: "iam:PassRole",
      Resource: teamRoles,
    },
  ],
};

async function delegateRoleCreation() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "PokedexDeveloperRole",
      PolicyName: "DelegatedRoleManagement",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
    solutionCode: `${header("PutRolePolicyCommand")}
const boundaryArn = "arn:aws:iam::111122223333:policy/PokedexDeveloperBoundary";
const teamRoles = "arn:aws:iam::111122223333:role/pokedex-*";

const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "ManageTeamRoles",
      Effect: "Allow",
      Action: ["iam:CreateRole", "iam:PutRolePolicy", "iam:AttachRolePolicy"],
      Resource: teamRoles,
      Condition: {
        StringEquals: { "iam:PermissionsBoundary": boundaryArn },
      },
    },
    {
      Sid: "PassTeamRoles",
      Effect: "Allow",
      Action: "iam:PassRole",
      Resource: teamRoles,
    },
  ],
};

async function delegateRoleCreation() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "PokedexDeveloperRole",
      PolicyName: "DelegatedRoleManagement",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
  },

  "quest-11": {
    brief:
      "Every regional team gets its own `<team>-pokedex` table, tagged `team=<name>`, and every team member's role session carries a `team` tag. One policy on the shared `RegionTeamRole` should let each team reach only its own tables. This version hard-codes Alola, so it works for one team and locks out the rest.",
    goal: "The Alola team reaches `alola-pokedex`, the Galar team reaches `galar-pokedex`, neither reaches the other's table, and an untagged table is reachable by nobody — from one statement.",
    problemCode: `${header("PutRolePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "OwnRegionTables",
      Effect: "Allow",
      Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
      Resource: "arn:aws:dynamodb:ap-south-1:111122223333:table/*",
      Condition: {
        // ⬇️ Hard-coded: only the Alola team can use this.
        StringEquals: { "aws:ResourceTag/team": "alola" },
      },
    },
  ],
};

async function tagBasedAccess() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "RegionTeamRole",
      PolicyName: "OwnRegionTables",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
    solutionCode: `${header("PutRolePolicyCommand")}
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "OwnRegionTables",
      Effect: "Allow",
      Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
      Resource: "arn:aws:dynamodb:ap-south-1:111122223333:table/*",
      Condition: {
        StringEquals: { "aws:ResourceTag/team": "\${aws:PrincipalTag/team}" },
      },
    },
  ],
};

async function tagBasedAccess() {
  await client.send(
    new PutRolePolicyCommand({
      RoleName: "RegionTeamRole",
      PolicyName: "OwnRegionTables",
      PolicyDocument: JSON.stringify(policy),
    })
  );
}`,
  },

  "quest-12": {
    brief:
      "The review turned up two leftovers. The `pokedex-api` IAM user from Quest 2 still exists, and its access key `AKIAIOSFODNN7EXAMPLE` hasn't been used since the role took over. And the account has an Access Analyzer watching for external access, but nothing watching for permissions nobody uses. This code creates the wrong kind of analyzer and leaves the user in place. Set up unused-access findings, then retire the key and the user.",
    goal: "An analyzer that reports unused access (90-day window), the old access key deleted, and the `pokedex-api` user gone.",
    problemCode: `// @ts-nocheck
import { AccessAnalyzerClient, CreateAnalyzerCommand } from "@aws-sdk/client-accessanalyzer";
import { IAMClient, DeleteAccessKeyCommand, DeleteUserCommand } from "@aws-sdk/client-iam";

const analyzer = new AccessAnalyzerClient({ region: "ap-south-1" });
const iam = new IAMClient({ region: "ap-south-1" });

async function closeTheReview() {
  await analyzer.send(
    new CreateAnalyzerCommand({
      analyzerName: "pokedex-unused-access",
      // ⬇️ "ACCOUNT" finds resources shared outside the account — the analyzer that already exists.
      type: "ACCOUNT",
    })
  );

  // ⬇️ Retire the pokedex-api user: its key first, then the user.

}`,
    solutionCode: `// @ts-nocheck
import { AccessAnalyzerClient, CreateAnalyzerCommand } from "@aws-sdk/client-accessanalyzer";
import { IAMClient, DeleteAccessKeyCommand, DeleteUserCommand } from "@aws-sdk/client-iam";

const analyzer = new AccessAnalyzerClient({ region: "ap-south-1" });
const iam = new IAMClient({ region: "ap-south-1" });

async function closeTheReview() {
  await analyzer.send(
    new CreateAnalyzerCommand({
      analyzerName: "pokedex-unused-access",
      type: "ACCOUNT_UNUSED_ACCESS",
      configuration: { unusedAccess: { unusedAccessAge: 90 } },
    })
  );

  await iam.send(new DeleteAccessKeyCommand({ UserName: "pokedex-api", AccessKeyId: "AKIAIOSFODNN7EXAMPLE" }));
  await iam.send(new DeleteUserCommand({ UserName: "pokedex-api" }));
}`,
  },
};
