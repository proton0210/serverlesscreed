import { FiActivity, FiAlertTriangle, FiCheckCircle, FiClock, FiCloud, FiEye, FiGitBranch, FiGlobe, FiKey, FiLayers, FiLock, FiRefreshCw, FiShield, FiTag, FiTrendingUp, FiUserCheck, FiUsers } from "react-icons/fi";
import { SessionTimeline } from "@/components/iam/session-timeline";
import { TABLE, h, js, json, yaml, type RawContent } from "./shared";

export const part2: RawContent = {
  // -------------------------------------------------------------------------
  "quest-7": {
    intro: (
      <>
        The Aether Foundation runs its own AWS account and wants to pull Pokédex data into its research pipeline. Copying your access keys to them is out of the question. Instead
        you create a role in <em>your</em> account that <em>their</em> account may assume — and you make sure nobody can trick Aether into using it on someone else&apos;s behalf.
      </>
    ),
    keyTakeaways: [
      <>Cross-account access is a role in the owning account whose trust policy names the other account, plus a policy in the other account allowing <code>sts:AssumeRole</code>.</>,
      <>Both sides must allow it. A trust policy alone grants nothing to a principal whose own policies don&apos;t let it assume the role.</>,
      <>When the other account is a third party that serves many customers, require an <strong>external ID</strong> to stop the confused deputy.</>,
    ],
    sections: [
      {
        title: h(FiGlobe, "Two accounts, one role"),
        paragraphs: [
          <>
            A trust policy can name a whole account: <code>{`{ "AWS": "arn:aws:iam::444455556666:root" }`}</code>. That doesn&apos;t mean the other account&apos;s root user;
            it means &ldquo;any principal in that account, if that account&apos;s own policies let it&rdquo;. Aether&apos;s administrators then decide which of their roles may
            call <code>sts:AssumeRole</code> on your role&apos;s ARN. Access needs a yes from both accounts.
          </>,
          <>
            The permissions the role carries are still yours to write. Give <code>AetherResearchRole</code> read access to the table and nothing else; Aether&apos;s code assumes the
            role, receives temporary credentials and reads with them.
          </>,
        ],
        codeSnippets: [
          json(
            "In Aether's account: who may assume your role",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "sts:AssumeRole",
      "Resource": "arn:aws:iam::111122223333:role/AetherResearchRole"
    }
  ]
}`
          ),
        ],
        callout: <>Prefer naming a specific role (<code>arn:aws:iam::444455556666:role/PokedexIngest</code>) over the whole account when you can. Naming the account delegates the choice to their admins; naming the role keeps it with you.</>,
      },
      {
        title: h(FiAlertTriangle, "The confused deputy"),
        paragraphs: [
          <>
            Aether&apos;s ingest tool works for dozens of labs, each of which created a role for it. The tool is a <strong>deputy</strong>: it acts on behalf of whoever asks. A rival
            lab signs up, and in the &ldquo;role ARN&rdquo; box types <em>your</em> role&apos;s ARN. Aether&apos;s account is trusted, so the assume succeeds, and the rival now reads
            your table through Aether. Aether did nothing wrong; it was confused.
          </>,
          <>
            The fix is a secret that only you and Aether know, agreed when you set up the integration: the <strong>external ID</strong>. Your trust policy requires it; Aether&apos;s
            tool sends the external ID stored on <em>your</em> account record. The rival doesn&apos;t know it, so their request to assume your role fails.
          </>,
        ],
        codeSnippets: [
          json(
            "Trust policy with an external ID",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::444455556666:root" },
      "Action": "sts:AssumeRole",
      "Condition": {
        "StringEquals": { "sts:ExternalId": "aether-pokedex-2026" }
      }
    }
  ]
}`
          ),
        ],
        bullets: [
          <>An external ID isn&apos;t a password: it&apos;s not secret from Aether, and the trust policy stores it in plain text. It just has to be unique per customer and unguessable by other customers. Let the third party generate it.</>,
          <>Services that call into your account are the same pattern. <code>aws:SourceArn</code> and <code>aws:SourceAccount</code> conditions stop the confused deputy when the deputy is an AWS service (an S3 bucket invoking your Lambda, say).</>,
          <>To trust every account in your own organisation at once, use <code>aws:PrincipalOrgID</code> instead of listing accounts.</>,
        ],
      },
      {
        title: h(FiEye, "Seeing who you trust"),
        paragraphs: [
          <>
            <code>UpdateAssumeRolePolicy</code> replaces a role&apos;s trust policy. Before you save one, read it as an outsider would. <strong>IAM Access Analyzer</strong> does this
            continuously: it reports every role, bucket, key and queue that a principal outside your zone of trust can reach, and a <code>Principal: &quot;*&quot;</code> trust policy
            shows up within minutes as a public finding.
          </>,
        ],
        codeSnippets: [
          js(
            "Replace the trust policy",
            `import { UpdateAssumeRolePolicyCommand } from "@aws-sdk/client-iam";

await client.send(
  new UpdateAssumeRolePolicyCommand({
    RoleName: "AetherResearchRole",
    PolicyDocument: JSON.stringify(trustPolicy),
  })
);
// Trust policies may be up to 2,048 characters (adjustable to 8,192).`
          ),
        ],
      },
    ],
    quiz: {
      prompt: <>What does the <code>sts:ExternalId</code> condition protect against?</>,
      options: [
        "A) A third party being tricked into using your role for one of its other customers",
        "B) Credentials being read in transit between the two accounts",
        "C) A typo in the trusted account ID — STS checks the external ID against it",
        "D) Nothing on its own; STS requires one on every cross-account AssumeRole call anyway",
      ],
      answer: <>The external ID ties the role to one customer record on the third party&apos;s side. Someone else using the same third party can&apos;t supply your ID, so the trust policy&apos;s condition fails for them.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-8": {
    intro: (
      <>
        A nightly job counts Pokédex entries by assuming <code>PokedexAuditRole</code>. The role can write as well as read, and the code asks for a twelve-hour session so the job
        &ldquo;never runs out of time&rdquo;. STS says no. This quest is about what you actually receive when you assume a role, and how to ask for less of it.
      </>
    ),
    keyTakeaways: [
      <><code>AssumeRole</code> returns an access key, a secret and a <strong>session token</strong> with an expiry. Every request made with them is a request by the role.</>,
      <>A role&apos;s <code>MaxSessionDuration</code> (1–12 hours) caps <code>DurationSeconds</code>. Role chaining caps every session at one hour.</>,
      <>A <strong>session policy</strong> narrows a session below the role&apos;s permissions. It can never add any.</>,
    ],
    sections: [
      {
        title: h(FiKey, "What STS hands back"),
        paragraphs: [
          <>
            AWS Security Token Service is the part of IAM that mints temporary credentials. <code>AssumeRole</code> checks the trust policy, then returns three strings and an
            expiry time. The caller uses them like any credentials — the SDK&apos;s <code>fromTemporaryCredentials</code> provider does it for you — and when they expire,
            every request fails with <code>ExpiredToken</code> until the role is assumed again.
          </>,
        ],
        codeSnippets: [
          js(
            "Assume a role for one job",
            `import { STSClient, AssumeRoleCommand } from "@aws-sdk/client-sts";

const sts = new STSClient({ region: "ap-south-1" });
const { Credentials, AssumedRoleUser } = await sts.send(
  new AssumeRoleCommand({
    RoleArn: "arn:aws:iam::111122223333:role/PokedexAuditRole",
    RoleSessionName: "nightly-audit",   // shows up in CloudTrail
    DurationSeconds: 3600,
  })
);
// AssumedRoleUser.Arn → arn:aws:sts::111122223333:assumed-role/PokedexAuditRole/nightly-audit`
          ),
        ],
        table: {
          headers: ["Field", "Meaning"],
          rows: [
            [<code key="a">RoleSessionName</code>, "2–64 characters. Appears in every CloudTrail record the session makes; make it say who and why."],
            [<code key="b">DurationSeconds</code>, "900 up to the role's MaxSessionDuration. Omit it and you get one hour."],
            [<code key="c">Policy</code>, "An optional session policy (next section)."],
            [<code key="d">ExternalId</code>, "Sent when the trust policy requires one (Quest 7)."],
            [<code key="e">Tags</code>, "Session tags, usable in conditions as aws:PrincipalTag (Quest 11)."],
          ],
        },
      },
      {
        title: h(FiClock, "How long a session lives"),
        paragraphs: [
          <>
            Every role has a <code>MaxSessionDuration</code>, one hour by default and at most twelve. A caller may ask for anything from 15 minutes up to that limit; asking for
            more is a <code>ValidationError</code>, not a shorter session. One more rule: if the caller is <em>itself</em> a role session, that&apos;s <strong>role chaining</strong>,
            and the new session can&apos;t exceed one hour however the role is configured.
          </>,
        ],
        visual: <SessionTimeline />,
        callout: <>Long sessions aren&apos;t a convenience, they&apos;re an exposure window. A leaked one-hour token is a one-hour problem. Let the SDK refresh credentials instead of asking for twelve hours.</>,
      },
      {
        title: h(FiLayers, "Session policies: ask for less"),
        paragraphs: [
          <>
            Pass a <code>Policy</code> to <code>AssumeRole</code> and the session&apos;s permissions become the <strong>intersection</strong> of the role&apos;s policies and that
            document. The audit job assumes a role that can write, but its session can only read. If the job is compromised, the attacker holds read-only credentials.
          </>,
          <>
            Session policies can&apos;t grant anything the role lacks, and they&apos;re bounded in size (2,048 characters, together with any managed policy ARNs you pass). They&apos;re
            ideal for one principal with several jobs of different scope — and for handing a narrower session to a less trusted component.
          </>,
        ],
        codeSnippets: [
          json(
            "Read-only session for the audit",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["dynamodb:Scan", "dynamodb:Query"],
      "Resource": "${TABLE}"
    }
  ]
}`
          ),
        ],
      },
    ],
    quiz: {
      prompt: <>A role session (not a user) assumes a second role with <code>MaxSessionDuration</code> of 4 hours and asks for <code>DurationSeconds: 7200</code>. What happens?</>,
      options: [
        "A) A 2-hour session — 7200 is within the role's maximum",
        "B) A 4-hour session — STS rounds up to the role's maximum",
        "C) A ValidationError — role chaining caps the session at one hour",
        "D) A 1-hour session, issued silently in place of the 2 hours asked for",
      ],
      answer: <>Assuming a role from a role session is role chaining, and chained sessions are capped at one hour. Asking for more than 3,600 seconds fails with a <code>ValidationError</code>; ask for 3,600 or less.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-9": {
    intro: (
      <>
        GitHub Actions deploys the Pokédex backend. The obvious setup — an IAM user, an access key, two repository secrets — puts a long-term key for your production account in a
        system you don&apos;t run. OIDC federation replaces the key with a short-lived token GitHub signs for each workflow run, which STS exchanges for role credentials. Getting
        the trust policy right is the whole job.
      </>
    ),
    keyTakeaways: [
      <>An OIDC identity provider in IAM tells STS whose tokens to accept. The role&apos;s trust policy then allows <code>sts:AssumeRoleWithWebIdentity</code> for that provider.</>,
      <>The provider alone is not enough. Conditions on the token&apos;s <code>aud</code> and <code>sub</code> claims decide <em>which</em> workflows may assume the role.</>,
      <>Pin <code>sub</code> to the repository and branch (or environment) that deploys. Checking only <code>aud</code> trusts every repository on GitHub.</>,
    ],
    sections: [
      {
        title: h(FiCloud, "How web identity federation works"),
        bullets: [
          <>You register <code>https://token.actions.githubusercontent.com</code> as an <strong>OIDC identity provider</strong> in IAM, with audience <code>sts.amazonaws.com</code>.</>,
          <>A workflow run asks GitHub for a JSON Web Token. GitHub signs it and fills in claims: <code>iss</code> (GitHub), <code>aud</code>, and <code>sub</code>, which names the repository and the branch, tag, environment or pull request that&apos;s running.</>,
          <>The workflow calls <code>AssumeRoleWithWebIdentity</code> with the token. STS verifies the signature against GitHub&apos;s published keys, checks the role&apos;s trust policy against the claims, and returns temporary credentials.</>,
          <>The token expires in minutes; the credentials expire with the session. Nothing is stored anywhere.</>,
        ],
        codeSnippets: [
          json(
            "What a GitHub token's claims look like",
            `{
  "iss": "https://token.actions.githubusercontent.com",
  "aud": "sts.amazonaws.com",
  "sub": "repo:alola-pokedex/backend:ref:refs/heads/main",
  "repository": "alola-pokedex/backend",
  "ref": "refs/heads/main",
  "exp": 1760520300
}`
          ),
        ],
      },
      {
        title: h(FiLock, "The trust policy"),
        paragraphs: [
          <>
            Every claim becomes a condition key named <code>&lt;provider&gt;:&lt;claim&gt;</code>. Two conditions do the work: <code>aud</code> must be{" "}
            <code>sts.amazonaws.com</code>, proving the token was minted for AWS, and <code>sub</code> must match your repository. Patterns need <code>StringLike</code>;{" "}
            <code>StringEquals</code> treats <code>*</code> as a literal asterisk.
          </>,
        ],
        codeSnippets: [
          json(
            "Trust one repository, one branch",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
        "StringLike":   { "token.actions.githubusercontent.com:sub": "repo:alola-pokedex/backend:ref:refs/heads/main" }
      }
    }
  ]
}`
          ),
        ],
        table: {
          headers: ["sub pattern", "Who can deploy"],
          rows: [
            [<code key="a">repo:alola-pokedex/backend:ref:refs/heads/main</code>, "Pushes to main only"],
            [<code key="b">repo:alola-pokedex/backend:environment:production</code>, "Jobs that target the production environment (with its approval rules)"],
            [<code key="c">repo:alola-pokedex/backend:pull_request</code>, "Pull request workflows — fine for a preview role, not for production"],
            [<code key="d">repo:alola-pokedex/backend:*</code>, "Any branch, tag or PR in the repository, including a contributor's branch"],
            [<code key="e">(no sub condition)</code>, "Every workflow in every GitHub repository"],
          ],
          caption: "Pull requests from forks can't mint tokens for your repository, but a branch in your own repository can — pin the branch.",
        },
      },
      {
        title: h(FiCheckCircle, "The same idea everywhere"),
        paragraphs: [
          <>
            GitLab, Bitbucket, CircleCI, Kubernetes service accounts, Terraform Cloud and Google Cloud all issue OIDC tokens and use this exact mechanism. Workloads that can&apos;t —
            on-premises servers with a company PKI — use <strong>IAM Roles Anywhere</strong>, which exchanges an X.509 certificate for role credentials. People get the same treatment
            through IAM Identity Center or SAML. The long-term access key is the last resort, not the default.
          </>,
        ],
        codeSnippets: [
          yaml(
            "The workflow side",
            `# .github/workflows/deploy.yml
permissions:
  id-token: write     # lets the job request a token
  contents: read
steps:
  - uses: aws-actions/configure-aws-credentials@v4
    with:
      role-to-assume: arn:aws:iam::111122223333:role/PokedexDeployRole
      aws-region: ap-south-1`
          ),
        ],
      },
    ],
    quiz: {
      prompt: <>A deploy role&apos;s trust policy checks only that <code>token.actions.githubusercontent.com:aud</code> equals <code>sts.amazonaws.com</code>. Who can assume it?</>,
      options: [
        "A) Any GitHub Actions workflow, in any repository on GitHub",
        "B) Only workflows in your repository, since the provider lives in your account",
        "C) Only repositories owned by your GitHub organisation",
        "D) Nobody, until a sub condition is added to the trust policy",
      ],
      answer: <>Every GitHub-issued token carries the same issuer and, by default, the same audience. Without a <code>sub</code> condition, nothing in the trust policy mentions your repository, so any workflow anywhere can present a valid token.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-10": {
    intro: (
      <>
        Developers on the Pokédex team want to create the execution roles for their own functions without filing a ticket. Give them <code>iam:CreateRole</code> and{" "}
        <code>iam:AttachRolePolicy</code> and they can — including a role with <code>AdministratorAccess</code> that their Lambda then runs as. Delegating IAM safely needs a ceiling.
        AWS has three: <strong>permissions boundaries</strong> inside an account, and <strong>SCPs</strong> and <strong>RCPs</strong> across an organisation.
      </>
    ),
    keyTakeaways: [
      <>A permissions boundary is a managed policy that sets the <em>maximum</em> a role or user can have. Effective permissions are the intersection of boundary and identity policies.</>,
      <>Delegation works by allowing <code>iam:CreateRole</code> only with the <code>iam:PermissionsBoundary</code> condition — and never allowing the boundary to be removed.</>,
      <>SCPs cap every principal in an account; RCPs cap every resource. Neither grants anything; both are evaluated before identity policies.</>,
    ],
    sections: [
      {
        title: h(FiTrendingUp, "Privilege escalation, step by step"),
        bullets: [
          <>A developer&apos;s role allows <code>iam:CreateRole</code>, <code>iam:AttachRolePolicy</code> and <code>iam:PassRole</code> on <code>role/pokedex-*</code>.</>,
          <>They create <code>pokedex-helper</code> with a trust policy for Lambda, attach <code>AdministratorAccess</code>, and pass it to a new function.</>,
          <>The function runs as an administrator. The developer invokes it. Every policy on the developer&apos;s own role was respected, and the account is theirs.</>,
        ],
        callout: <>Any permission to create or modify principals (<code>iam:*</code>, <code>sts:AssumeRole</code> on broad resources, <code>iam:PassRole</code>) is a path to every permission those principals can have. Treat IAM write permissions as administrator permissions unless something caps them.</>,
      },
      {
        title: h(FiShield, "Permissions boundaries"),
        paragraphs: [
          <>
            A boundary is an ordinary managed policy, attached to a role or user as its ceiling. It grants nothing. The principal can do only what <em>both</em> its identity
            policies and its boundary allow. Attach <code>AdministratorAccess</code> to a role whose boundary allows only DynamoDB, and the role has DynamoDB.
          </>,
          <>
            Delegation is then two policies. The boundary (<code>PokedexDeveloperBoundary</code>) says what any role a developer creates may ever do. The developer&apos;s own
            policy allows <code>iam:CreateRole</code> and friends only when the request sets that exact boundary, which IAM exposes as the condition key{" "}
            <code>iam:PermissionsBoundary</code>.
          </>,
        ],
        codeSnippets: [
          json(
            "Create roles, but only bounded ones",
            `{
  "Sid": "ManageTeamRoles",
  "Effect": "Allow",
  "Action": ["iam:CreateRole", "iam:PutRolePolicy", "iam:AttachRolePolicy"],
  "Resource": "arn:aws:iam::111122223333:role/pokedex-*",
  "Condition": {
    "StringEquals": {
      "iam:PermissionsBoundary": "arn:aws:iam::111122223333:policy/PokedexDeveloperBoundary"
    }
  }
}`
          ),
        ],
        bullets: [
          <>Don&apos;t grant <code>iam:DeleteRolePermissionsBoundary</code> or <code>iam:PutRolePermissionsBoundary</code> — or the ceiling comes off. Deny them explicitly if the boundary policy itself is broad.</>,
          <>Protect the boundary policy: a developer who can edit <code>PokedexDeveloperBoundary</code> can raise their own ceiling.</>,
          <><code>iam:PassRole</code> on the same resource pattern lets them hand their bounded role to a Lambda or an EC2 instance.</>,
        ],
      },
      {
        title: h(FiGitBranch, "Organisation-wide: SCPs and RCPs"),
        paragraphs: [
          <>
            A boundary caps one principal. A <strong>service control policy</strong> caps every principal in an account, applied from AWS Organizations to an OU or account. A{" "}
            <strong>resource control policy</strong> does the same for every resource in the account, so even a bucket policy can&apos;t share data outside the organisation. Both are
            evaluated before any identity policy, and neither grants permissions — they only remove the possibility.
          </>,
        ],
        table: {
          headers: ["Guardrail", "Caps", "Typical rule"],
          rows: [
            ["Permissions boundary", "One role or user", "Roles developers create can touch DynamoDB, S3 and Logs, nothing else"],
            ["SCP", "All principals in an account or OU", "Deny every action outside ap-south-1; deny leaving the organisation; deny disabling CloudTrail"],
            ["RCP", "All resources in an account or OU", "Deny access to any S3 bucket or KMS key from principals outside the organisation"],
          ],
          caption: "The management account is exempt from SCPs — one more reason to run nothing in it.",
        },
        codeSnippets: [
          json(
            "An SCP that pins the organisation to one Region",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Deny",
      "NotAction": ["iam:*", "sts:*", "organizations:*", "support:*", "budgets:*", "cloudfront:*", "route53:*"],
      "Resource": "*",
      "Condition": { "StringNotEquals": { "aws:RequestedRegion": "ap-south-1" } }
    }
  ]
}`
          ),
        ],
      },
    ],
    quiz: {
      prompt: <>A role has a permissions boundary that allows <code>s3:*</code> and an identity policy that allows <code>dynamodb:*</code>. What can the role do?</>,
      options: [
        "A) Both S3 and DynamoDB — the boundary adds S3 to what the identity policy grants",
        "B) Only DynamoDB — identity policies take precedence over boundaries",
        "C) Only S3 — the boundary takes precedence over identity policies",
        "D) Nothing — the intersection of the two sets of permissions is empty",
      ],
      answer: <>A boundary never grants; it caps. An action must be allowed by both the identity policy and the boundary. S3 isn&apos;t in the identity policy, DynamoDB isn&apos;t in the boundary, so every request is implicitly denied.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-11": {
    intro: (
      <>
        Alola, Galar, Paldea: each regional team gets its own <code>&lt;team&gt;-pokedex</code> table, and a new team launches every few months. Writing a policy per team means a
        new policy, a new review and a new role every launch. With <strong>attribute-based access control</strong> you write one policy that reads a <code>team</code> tag on the
        caller and a <code>team</code> tag on the table, and lets them in when the tags agree.
      </>
    ),
    keyTakeaways: [
      <><code>aws:ResourceTag/&lt;key&gt;</code> is a tag on the resource; <code>aws:PrincipalTag/&lt;key&gt;</code> a tag on the caller (or their session). Compare the two in a condition.</>,
      <>ABAC scales: new teams and tables need tags, not policies. RBAC with a role per team needs a new role and policy every time.</>,
      <>Tags are now access control, so guard who can set them: <code>aws:RequestTag</code> and <code>aws:TagKeys</code> conditions on tagging actions.</>,
    ],
    sections: [
      {
        title: h(FiTag, "One policy, every team"),
        paragraphs: [
          <>
            Each team member&apos;s session carries <code>team=galar</code> (a tag on their role, or a session tag passed when they federate in). Each table carries{" "}
            <code>team=galar</code>. The policy allows an action when the two match — written with a policy variable on the right-hand side, so IAM compares the request&apos;s
            own values.
          </>,
        ],
        codeSnippets: [
          json(
            "Tag equals tag",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "OwnRegionTables",
      "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
      "Resource": "arn:aws:dynamodb:ap-south-1:111122223333:table/*",
      "Condition": {
        "StringEquals": { "aws:ResourceTag/team": "\${aws:PrincipalTag/team}" }
      }
    }
  ]
}`
          ),
        ],
        table: {
          headers: ["Caller tag", "Table tag", "Decision"],
          rows: [
            ["team=alola", "team=alola", "Allowed"],
            ["team=galar", "team=alola", "Denied — the strings differ"],
            ["team=alola", "(no tag)", "Denied — a missing key fails StringEquals"],
            ["(no tag)", "team=alola", "Denied — the variable has no value, so nothing matches"],
          ],
          caption: "A new Paldea team needs a role tagged team=paldea and tables tagged the same. The policy doesn't change.",
        },
      },
      {
        title: h(FiUsers, "ABAC versus RBAC"),
        paragraphs: [
          <>
            Role-based access control gives each job its own role and policy: clear, auditable, and linear in the number of teams and resource sets. Attribute-based access control
            keeps a handful of policies and moves the decision into tags. Most accounts use both — RBAC for the broad shape (developers, auditors, deployers) and ABAC within it
            (which team&apos;s resources).
          </>,
        ],
        bullets: [
          <>ABAC needs services that support <code>aws:ResourceTag</code> for the actions you use. Most do; the Service Authorization Reference lists the condition keys per action.</>,
          <>Session tags let federated users carry attributes from your identity provider (department, cost centre) straight into the condition context.</>,
          <><code>StringEquals</code> compares tag values exactly, so <code>Galar</code> and <code>galar</code> are different teams. Pick a convention (lowercase values) and enforce it when tags are set.</>,
        ],
      },
      {
        title: h(FiLock, "Protect the tags"),
        paragraphs: [
          <>
            Once tags grant access, changing a tag is changing a permission. Someone who can run <code>dynamodb:TagResource</code> on any table can re-tag Galar&apos;s table as
            Alola&apos;s. Limit tagging actions with <code>aws:RequestTag/team</code> (the value being set) and <code>aws:TagKeys</code> (which keys the request touches), and
            allow changing the <code>team</code> tag only to the caller&apos;s own team — or to nobody but administrators.
          </>,
        ],
        codeSnippets: [
          json(
            "Only tag resources with your own team",
            `{
  "Effect": "Allow",
  "Action": ["dynamodb:TagResource", "dynamodb:CreateTable"],
  "Resource": "arn:aws:dynamodb:ap-south-1:111122223333:table/*",
  "Condition": {
    "StringEquals": { "aws:RequestTag/team": "\${aws:PrincipalTag/team}" },
    "ForAllValues:StringEquals": { "aws:TagKeys": ["team"] }
  }
}`
          ),
        ],
      },
    ],
    quiz: {
      prompt: <>The ABAC condition is <code>&quot;aws:ResourceTag/team&quot;: &quot;$&#123;aws:PrincipalTag/team&#125;&quot;</code>. A new table is created without a <code>team</code> tag. Who can read it?</>,
      options: [
        "A) Only callers whose own tag is also missing — two missing values are equal",
        "B) Everyone — an untagged resource matches any value in a condition",
        "C) Nobody through this policy — the missing resource tag fails StringEquals",
        "D) Only the team that created the table, through the aws:PrincipalArn default",
      ],
      answer: <>A condition on a key that isn&apos;t in the request context is false (unless you use an <code>…IfExists</code> operator). With no <code>team</code> tag on the table, the statement never applies, and the table is readable only through some other policy.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-12": {
    intro: (
      <>
        Every function has a role, every role has a scoped policy, partners and CI come in through federation. Before the Pokédex opens to the whole region, the Champion
        reviews the account the way an auditor would: who the humans are, what has been granted and never used, how the root user is kept, and what you&apos;d see if something
        went wrong.
      </>
    ),
    keyTakeaways: [
      <>People sign in through IAM Identity Center or federation and get temporary credentials; workloads use roles. IAM users with keys are the documented exception.</>,
      <>IAM Access Analyzer finds external access, unused access and policy mistakes before an attacker does.</>,
      <>Root is for the handful of tasks only root can do. Lock it with MFA, remove its keys, and manage it centrally across the organisation.</>,
    ],
    sections: [
      {
        title: h(FiUserCheck, "Humans"),
        bullets: [
          <><strong>IAM Identity Center</strong> gives the team one sign-in to every account, with permission sets that become roles in each account and sessions that expire. Connect it to your identity provider or use its own directory; either way, MFA — ideally phishing-resistant passkeys or security keys.</>,
          <>Existing roles can be assigned to Identity Center users and groups through <strong>account access manager</strong>, so custom trust policies and role tags keep working.</>,
          <>Audit the IAM users that remain. Each needs a reason (a tool that can&apos;t federate), MFA for any console password, and access keys that are rotated and visible in the <strong>credential report</strong>.</>,
        ],
      },
      {
        title: h(FiEye, "Unused and external access"),
        paragraphs: [
          <>
            <strong>IAM Access Analyzer</strong> has three jobs. <em>External access</em> findings list every resource reachable from outside your zone of trust — a role trusting
            <code>*</code>, a bucket shared with another account. <em>Unused access</em> findings list roles, keys, passwords and permissions that haven&apos;t been used in the
            window you choose, so you can remove them. <em>Policy checks</em> validate documents against the grammar and best practices, and custom checks can fail a pull request
            that grants more than a reference policy.
          </>,
          <>
            Pair it with <strong>last accessed</strong> information on a role (which services and, for some, which actions it has used in the past 400 days) and with{" "}
            <strong>policy generation</strong>, which turns CloudTrail history into a least-privilege draft.
          </>,
        ],
        table: {
          headers: ["Question", "Tool"],
          rows: [
            ["Who outside the organisation can reach what?", "Access Analyzer external access findings"],
            ["Which roles and permissions has nobody used in 90 days?", "Access Analyzer unused access findings; role last accessed"],
            ["Is this policy valid and safe to merge?", "Access Analyzer policy validation and custom policy checks"],
            ["What would least privilege look like for this role?", "Access Analyzer policy generation from CloudTrail"],
            ["Which users still have passwords or old keys?", "IAM credential report"],
          ],
        },
      },
      {
        title: h(FiLock, "Root and break-glass"),
        bullets: [
          <>The root user can&apos;t be limited by any policy, so it must be used for nothing but the few root-only tasks (closing the account, some billing and support settings). Delete its access keys, require MFA, and keep the password out of daily reach.</>,
          <>With AWS Organizations, <strong>centralised root access</strong> removes root credentials from member accounts altogether; privileged tasks are run from the management account for short sessions.</>,
          <>Keep a documented <em>break-glass</em> role with administrator access and a tight trust policy, used only during incidents and alarmed on every use.</>,
        ],
      },
      {
        title: h(FiActivity, "Seeing it happen"),
        bullets: [
          <><strong>CloudTrail</strong> records every IAM and STS call — who assumed which role, with which session name, from where. Keep it on in every Region, in a bucket the account can&apos;t delete from.</>,
          <>Alarm on the calls that matter: root sign-in, <code>CreateAccessKey</code>, <code>AttachRolePolicy</code> with an administrator policy, changes to the trust policy of a privileged role.</>,
          <><strong>GuardDuty</strong> flags credential use that doesn&apos;t fit — an EC2 role&apos;s credentials suddenly used from outside AWS, say.</>,
          <>Prefer <strong>Regional STS endpoints</strong> and <code>AssumeRole</code> session names that identify the job. When a token leaks, the trail should tell you whose it was in one query.</>,
        ],
        callout: <>Security reviews aren&apos;t a launch task. Unused-access findings and the credential report are weekly reading; the Champion just made sure someone reads them. Your turn below sets the first one up — and retires the user you replaced with a role back in Quest 2.</>,
      },
    ],
    quiz: {
      prompt: <>Six engineers need console and CLI access to the Pokédex organisation&apos;s three accounts. What does AWS recommend?</>,
      options: [
        "A) One IAM user per engineer in each account, with MFA and rotated access keys",
        "B) IAM Identity Center with permission sets, giving one sign-in with MFA to every account",
        "C) One IAM user per engineer in the management account, assuming roles in the other two",
        "D) A shared break-glass user in each account, with its password rotated monthly",
      ],
      answer: <>Human access should be federated and temporary. IAM Identity Center (or SAML federation) issues role sessions in each account from one identity with MFA; no long-term keys exist to leak or rotate.</>,
    },
  },
};
