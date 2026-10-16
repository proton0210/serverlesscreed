import { FiAlertTriangle, FiBookOpen, FiCheckCircle, FiCpu, FiFileText, FiFilter, FiGitBranch, FiHash, FiKey, FiLayers, FiLock, FiPackage, FiRefreshCw, FiShield, FiSliders, FiTag, FiTarget, FiUserCheck, FiUsers } from "react-icons/fi";
import { DecisionExplorer } from "@/components/iam/decision-explorer";
import { BUCKET, TABLE, client, h, js, json, type RawContent } from "./shared";

export const part1: RawContent = {
  // -------------------------------------------------------------------------
  "quest-1": {
    intro: (
      <>
        Professor Kukui&apos;s Pokédex backend is live: a table, a bucket, a few functions. Now the questions start. May the API function read the table? May the intern delete it?
        May a partner lab in another account see anything at all? In AWS every one of those answers is written down in a <strong>policy</strong>, and IAM reads the policies
        before it lets a single request through.
      </>
    ),
    keyTakeaways: [
      <>A policy document is JSON: a <code>Version</code> and a list of statements, each with an <code>Effect</code>, <code>Action</code>s and <code>Resource</code>s.</>,
      <>Actions are named <code>service:Operation</code>; resources are named by ARN. A table name on its own means nothing to IAM.</>,
      <>Always write <code>Version: &quot;2012-10-17&quot;</code>. Without it IAM uses the 2008 language and policy variables stop working.</>,
    ],
    sections: [
      {
        title: h(FiShield, "Principals, requests and policies"),
        paragraphs: [
          <>
            Every call to AWS is made by a <strong>principal</strong>: a person signed in, a role a function is running as, or another AWS service. The call names an{" "}
            <strong>action</strong> (<code>dynamodb:GetItem</code>) and usually a <strong>resource</strong> (the table). IAM collects every policy that applies to that principal and
            that resource, evaluates them, and answers Allow or Deny.
          </>,
          <>
            By default the answer is Deny. Nothing in a fresh account can do anything until a policy says so — the one exception being the account&apos;s <strong>root user</strong>,
            which can do everything and which you therefore lock away (MFA, no access keys) and never use for daily work. Quest 12 comes back to that.
          </>,
        ],
        callout: <>Think of IAM as the Pokédex building&apos;s front desk. It doesn&apos;t care what you want to do; it cares whether a written rule lets <em>you</em> do <em>that</em> to <em>this</em>.</>,
      },
      {
        title: h(FiFileText, "The shape of a policy document"),
        paragraphs: [
          <>A policy is a JSON document. Each statement answers three questions: what effect, on which actions, for which resources.</>,
        ],
        codeSnippets: [
          json(
            "One statement",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadPokedex",
      "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:Query"],
      "Resource": "${TABLE}"
    }
  ]
}`
          ),
        ],
        table: {
          headers: ["Element", "What it says"],
          rows: [
            [<code key="v">Version</code>, "The policy language. Always \"2012-10-17\" — the only version that understands policy variables and newer condition features."],
            [<code key="s">Statement</code>, "One statement or a list. Each is evaluated on its own."],
            [<code key="i">Sid</code>, "An optional label (letters and numbers only). Shows up in error messages and reviews."],
            [<code key="e">Effect</code>, "\"Allow\" or \"Deny\". Quest 4 covers how the two combine."],
            [<code key="a">Action</code>, "Operations, written service:Operation. Wildcards work: dynamodb:Get*, dynamodb:*, *."],
            [<code key="r">Resource</code>, "ARNs the statement covers, or \"*\" for all. Some actions (iam:ListRoles) have no resource and need \"*\"."],
          ],
          caption: "Condition and Principal are the other two elements; they arrive in Quest 2 and Quest 5.",
        },
      },
      {
        title: h(FiHash, "ARNs: how AWS names things"),
        paragraphs: [
          <>
            An <strong>Amazon Resource Name</strong> identifies one resource anywhere in AWS. It has a fixed shape: <code>arn:partition:service:region:account-id:resource</code>. The
            Pokédex table is <code>{TABLE}</code>; its sprites bucket is <code>{BUCKET}</code> — S3 bucket names are global, so the Region and account fields stay empty.
          </>,
          <>
            Resource ARNs matter because a request names a resource and the policy must match it. A policy whose <code>Resource</code> is <code>alola-pokedex</code> matches nothing,
            and IAM refuses to save it: <code>MalformedPolicyDocument: Resource alola-pokedex must be in ARN format or &quot;*&quot;</code>.
          </>,
        ],
        table: {
          headers: ["Resource", "ARN"],
          rows: [
            ["The Pokédex table", <code key="a">{TABLE}</code>],
            ["Its secondary indexes", <code key="b">{TABLE}/index/*</code>],
            ["A sprite in the bucket", <code key="c">{BUCKET}/sprites/0722-rowlet.png</code>],
            ["The API function's role", <code key="d">arn:aws:iam::111122223333:role/PokedexApiRole</code>],
          ],
          caption: "IAM resources have no Region: IAM is a global service, and its ARNs leave that field empty.",
        },
      },
      {
        title: h(FiBookOpen, "Creating the policy with the SDK"),
        paragraphs: [
          <>
            The IAM API takes policy documents as <strong>JSON strings</strong>, so you build the object in code and <code>JSON.stringify</code> it. The service checks the grammar on
            the way in; a mistake comes back as <code>MalformedPolicyDocument</code> with a sentence that says what&apos;s wrong. <code>CreatePolicy</code> makes a standalone policy
            object you can attach to many roles — a <em>customer managed</em> policy. Quest 6 compares it with the inline kind.
          </>,
        ],
        codeSnippets: [
          js(
            "Create a customer managed policy",
            `${client}
import { CreatePolicyCommand } from "@aws-sdk/client-iam";

const { Policy } = await client.send(
  new CreatePolicyCommand({
    PolicyName: "PokedexTableRead",
    PolicyDocument: JSON.stringify(policy),
  })
);
console.log(Policy.Arn); // arn:aws:iam::111122223333:policy/PokedexTableRead`
          ),
        ],
        callout: <>Every action you ever write is listed, with its resource types and condition keys, in the Service Authorization Reference. When a name looks wrong, check it there — not in a blog post.</>,
      },
    ],
    quiz: {
      prompt: <>A policy allows <code>dynamodb:GetItem</code> on the table&apos;s ARN but has no <code>Version</code> element. What does IAM do?</>,
      options: [
        "A) It rejects the document with MalformedPolicyDocument",
        "B) It accepts it and ignores the statement until a Version is added",
        "C) It accepts it and reads it as the 2008-10-17 language",
        "D) It accepts it and reads it as the 2012-10-17 language",
      ],
      answer: <>IAM accepts a document without <code>Version</code> and defaults to 2008-10-17. The statement works, but anything that needs the 2012 language — policy variables above all — silently fails to match. That&apos;s why every policy starts with <code>&quot;Version&quot;: &quot;2012-10-17&quot;</code>.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-2": {
    intro: (
      <>
        The Pokédex API runs in a Lambda function, and a teammate &ldquo;gave it access&rdquo; by creating an IAM user, generating an access key and pasting it into the
        function&apos;s environment variables. That key now lives in a deployment script, a laptop, a Slack message. In AWS, code doesn&apos;t get keys. It gets a{" "}
        <strong>role</strong>.
      </>
    ),
    keyTakeaways: [
      <>A role is an identity with permissions but no password or long-term key. Whoever assumes it receives <strong>temporary credentials</strong> that expire on their own.</>,
      <>A role&apos;s <strong>trust policy</strong> says who may assume it. It names a <code>Principal</code> and allows <code>sts:AssumeRole</code> — nothing else.</>,
      <>Services like Lambda assume roles for you. The function never sees a key; the SDK finds the credentials in its environment.</>,
    ],
    sections: [
      {
        title: h(FiUsers, "Users, roles and what they're for"),
        paragraphs: [
          <>
            An <strong>IAM user</strong> is a permanent identity with its own credentials: a console password, up to two access keys. Keys are long-term secrets. They work until
            someone deletes them, which means every copy — in CI, on a laptop, in a backup — is a way in.
          </>,
          <>
            An <strong>IAM role</strong> has permissions but no credentials of its own. To use it, a principal <em>assumes</em> it and gets back temporary credentials: an access
            key, a secret and a session token that stop working after at most 12 hours (Quest 8). Nothing to rotate, nothing to leak for long.
          </>,
        ],
        table: {
          headers: ["Who needs access", "Give them"],
          rows: [
            ["A Lambda function, EC2 instance or ECS task", "An execution role — the service assumes it and injects credentials"],
            ["A person using the console or CLI", "A role via IAM Identity Center or federation (Quest 12); not a user with keys"],
            ["CI/CD on GitHub or GitLab", "A role assumed with an OIDC token (Quest 9)"],
            ["Another AWS account", "A role they're allowed to assume (Quest 7)"],
            ["A legacy tool that only takes a static key", "An IAM user, rotated and monitored — the exception, not the rule"],
          ],
        },
      },
      {
        title: h(FiUserCheck, "The trust policy"),
        paragraphs: [
          <>
            Every role has two kinds of policy. Its <strong>permissions policies</strong> say what the role can do (next quest). Its <strong>trust policy</strong> says who can become it.
            The trust policy is attached to the role itself rather than to a caller, so it has a <code>Principal</code> element — and because the role <em>is</em> the resource, it has
            no <code>Resource</code>.
          </>,
        ],
        codeSnippets: [
          json(
            "Trust policy for a Lambda execution role",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Service": "lambda.amazonaws.com" },
      "Action": "sts:AssumeRole"
    }
  ]
}`
          ),
        ],
        table: {
          headers: ["Principal", "Means"],
          rows: [
            [<code key="a">{`{ "Service": "lambda.amazonaws.com" }`}</code>, "The Lambda service, when running a function configured with this role"],
            [<code key="b">{`{ "AWS": "arn:aws:iam::444455556666:root" }`}</code>, "Any principal in account 444455556666 that its own policies allow (Quest 7)"],
            [<code key="c">{`{ "AWS": "arn:aws:iam::111122223333:role/Deployer" }`}</code>, "One specific role"],
            [<code key="d">{`{ "Federated": "arn:aws:iam::…:oidc-provider/…" }`}</code>, "Identities from an external identity provider (Quest 9)"],
            [<code key="e">&quot;*&quot;</code>, "Everyone. In a trust policy this means any AWS account can assume the role — IAM Access Analyzer flags it as public."],
          ],
        },
        callout: <>The trust policy grants exactly one thing: the right to call <code>sts:AssumeRole</code>. Putting <code>dynamodb:GetItem</code> in it does nothing — permissions live in the role&apos;s other policies.</>,
      },
      {
        title: h(FiCpu, "How the function gets its credentials"),
        paragraphs: [
          <>
            When Lambda starts your function it calls STS, assumes the execution role and puts the temporary credentials into the environment. The AWS SDK&apos;s default credential
            provider chain finds them there. Your code creates a client and sends requests; it never reads a key.
          </>,
          <>
            The same pattern holds on EC2 (the instance metadata service hands out role credentials), ECS and EKS (task and pod roles) and anything else that runs inside AWS.
            Hard-coding keys in code that runs on AWS is never necessary.
          </>,
        ],
        codeSnippets: [
          js(
            "Create the role",
            `${client}
import { CreateRoleCommand } from "@aws-sdk/client-iam";

const { Role } = await client.send(
  new CreateRoleCommand({
    RoleName: "PokedexApiRole",
    Description: "Execution role for the Pokédex API function",
    AssumeRolePolicyDocument: JSON.stringify(trustPolicy),
  })
);
// Role.Arn → arn:aws:iam::111122223333:role/PokedexApiRole
// Role names: up to 64 characters, unique in the account, not case-sensitive.`
          ),
        ],
      },
    ],
    quiz: {
      prompt: <>Why does a Lambda execution role need a trust policy at all?</>,
      options: [
        "A) It says who may assume the role — here, the Lambda service",
        "B) It lists which AWS actions the function may call",
        "C) It holds the access key the function signs its requests with",
        "D) It makes the role private; without one, any account can use it",
      ],
      answer: <>Trust and permissions are separate. The trust policy answers &ldquo;who may become this role?&rdquo; (<code>sts:AssumeRole</code> for <code>lambda.amazonaws.com</code>). The permissions policies, next quest, answer &ldquo;what may the role do?&rdquo;.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-3": {
    intro: (
      <>
        <code>PokedexApiRole</code> exists. To get the function working quickly, someone attached a policy with <code>dynamodb:*</code> on <code>*</code>. It works. It also lets a
        bug — or an attacker who finds one — delete every table in the account, including <code>trainer-secrets</code>. <strong>Least privilege</strong> means the role can do what
        the function does, and nothing more.
      </>
    ),
    keyTakeaways: [
      <>List the actions the code actually makes. Wildcards like <code>dynamodb:*</code> grant actions nobody asked for, including destructive ones.</>,
      <>Scope <code>Resource</code> to the ARNs the code touches. Secondary indexes have their own ARNs under <code>table/&lt;name&gt;/index/</code>.</>,
      <>Start broad while exploring, then narrow. IAM last-accessed data and Access Analyzer show which permissions a role really uses.</>,
    ],
    sections: [
      {
        title: h(FiTarget, "What the function actually does"),
        paragraphs: [
          <>
            Read the code before you write the policy. The API function makes four calls: <code>GetItem</code> and <code>PutItem</code> on <code>alola-pokedex</code>,{" "}
            <code>Query</code> on the table, and <code>Query</code> on its <code>by-type</code> global secondary index. That&apos;s three actions on two resource ARNs.
          </>,
          <>
            Everything else <code>dynamodb:*</code> includes — <code>DeleteTable</code>, <code>Scan</code>, <code>UpdateTable</code>, <code>CreateBackup</code> — is a permission
            with no code behind it. It can&apos;t help the function; it can only be misused.
          </>,
        ],
        codeSnippets: [
          json(
            "Exactly those calls",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PokedexAccess",
      "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
      "Resource": [
        "${TABLE}",
        "${TABLE}/index/*"
      ]
    }
  ]
}`
          ),
        ],
      },
      {
        title: h(FiFilter, "Wildcards, used on purpose"),
        paragraphs: [
          <>
            <code>*</code> and <code>?</code> work inside both actions and ARNs, and action matching ignores case. Used precisely, wildcards keep policies short:{" "}
            <code>dynamodb:BatchGet*</code> or <code>table/alola-pokedex/index/*</code>. Used lazily, they&apos;re how <code>s3:*</code> on <code>*</code> ends up on a function
            that reads one object.
          </>,
        ],
        table: {
          headers: ["Pattern", "Matches", "Risk"],
          rows: [
            [<code key="a">dynamodb:Get*</code>, "GetItem, GetRecords, GetShardIterator, …", "Low — reads only, but more than you think"],
            [<code key="b">dynamodb:*</code>, "Every DynamoDB action, now and in the future", "High — includes DeleteTable"],
            [<span key="c"><code>*</code> on <code>*</code></span>, "Everything, everywhere", "That's AdministratorAccess"],
            [<code key="d">{TABLE}/index/*</code>, "Every index of this one table", "Low and usually intended"],
          ],
          caption: "A wildcard also matches actions AWS adds later. dynamodb:* grew when DynamoDB added new APIs, without anyone changing the policy.",
        },
      },
      {
        title: h(FiRefreshCw, "Attaching it, and narrowing later"),
        paragraphs: [
          <>
            <code>PutRolePolicy</code> embeds an <strong>inline</strong> policy in the role. It replaces any inline policy of the same name, so re-running the code is safe. Quest 6
            compares inline with managed policies.
          </>,
          <>
            You won&apos;t always know the exact list up front. Two IAM features help you get there: <strong>last accessed information</strong> on a role shows which services and
            actions it has used in the past 400 days, and <strong>IAM Access Analyzer policy generation</strong> reads CloudTrail and writes a policy from the calls it actually saw.
          </>,
        ],
        codeSnippets: [
          js(
            "Attach an inline policy",
            `import { PutRolePolicyCommand } from "@aws-sdk/client-iam";

await client.send(
  new PutRolePolicyCommand({
    RoleName: "PokedexApiRole",
    PolicyName: "PokedexTableAccess",
    PolicyDocument: JSON.stringify(policy),
  })
);
// Inline policies on a role may add up to 10,240 characters (whitespace not counted).`
          ),
        ],
        callout: <>Least privilege is not about making the smallest policy. It&apos;s about the policy matching the code. When the code changes, the policy changes with it — in the same pull request.</>,
      },
    ],
    quiz: {
      prompt: <>A function only runs <code>Query</code> against <code>alola-pokedex</code> and its <code>by-type</code> index. Which statement is least privilege?</>,
      options: [
        "A) dynamodb:* on the table ARN and the index ARN",
        "B) dynamodb:Query on the table ARN",
        "C) dynamodb:Query on the table ARN and the index ARN",
        "D) dynamodb:Query on *, plus a Deny on every other table",
      ],
      answer: <>Option B is too tight: a Query against an index names the index ARN, which the table ARN doesn&apos;t match, so the call fails. Option C covers both resources with one action — exactly what the code does.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-4": {
    intro: (
      <>
        The media function&apos;s role allows <code>s3:*</code> on the sprites bucket. To make deletes impossible, someone added a second statement: <code>Deny s3:DeleteObject</code>.
        Then a test delete went straight through. Understanding why means understanding exactly how IAM combines statements — and it&apos;s simpler than it looks.
      </>
    ),
    keyTakeaways: [
      <>Everything starts as an <strong>implicit deny</strong>. A request is allowed only if some statement explicitly allows it.</>,
      <>An <strong>explicit deny</strong> anywhere wins over every allow. Inside a policy, it&apos;s the only way to make an action impossible however many allows are added later.</>,
      <>A Deny only works if it <em>matches</em> the request: same action, same resource, conditions true. S3 objects and buckets have different ARNs.</>,
    ],
    sections: [
      {
        title: h(FiGitBranch, "The evaluation logic"),
        paragraphs: [
          <>
            For every request, the enforcement code gathers all applicable policies — identity policies on the principal, the resource&apos;s own policy, the organisation&apos;s
            SCPs and RCPs, a permissions boundary, a session policy — and walks them in a fixed order.
          </>,
        ],
        bullets: [
          <><strong>1. Explicit deny.</strong> If any statement in any policy denies the request, the answer is Deny. Done.</>,
          <><strong>2. Organisation policies.</strong> If the account is in an organisation with SCPs or RCPs, one of them must allow the action, or it&apos;s denied.</>,
          <><strong>3. Resource-based policy.</strong> Within one account, an allow in the resource&apos;s policy for this principal is enough: the request is allowed and the walk ends.</>,
          <><strong>4. Identity-based policy.</strong> Otherwise a policy on the principal must allow it, or the request is implicitly denied.</>,
          <><strong>5. Permissions boundary, 6. Session policy.</strong> If the principal has one, it must allow the action too. Quests 8 and 10 add these.</>,
        ],
        callout: <>For now, steps 1 and 4 are the whole story: a Deny that matches, or no Allow at all. The explorer below has switches for every layer, so you can see where SCPs, boundaries and session policies slot in when you reach them.</>,
        visual: <DecisionExplorer />,
      },
      {
        title: h(FiAlertTriangle, "Why the Deny didn't match"),
        paragraphs: [
          <>
            An S3 bucket and the objects in it have different ARNs. The bucket is <code>{BUCKET}</code>. An object is <code>{BUCKET}/sprites/0722-rowlet.png</code>, and object
            actions — <code>GetObject</code>, <code>PutObject</code>, <code>DeleteObject</code> — carry the <em>object</em> ARN in the request.
          </>,
          <>
            The Deny named the bucket ARN. A <code>DeleteObject</code> request names an object ARN. Step 1 found no matching Deny; step 4 found the <code>s3:*</code> Allow, which does
            match <code>{`${BUCKET}/*`}</code>. Result: Allow. The fix is one character pattern: deny on <code>{`${BUCKET}/*`}</code>.
          </>,
        ],
        codeSnippets: [
          json(
            "A Deny that matches object deletes",
            `{
  "Sid": "NeverDelete",
  "Effect": "Deny",
  "Action": ["s3:DeleteObject", "s3:DeleteObjectVersion"],
  "Resource": "${BUCKET}/*"
}`
          ),
        ],
        table: {
          headers: ["Action", "Resource in the request"],
          rows: [
            [<code key="a">s3:ListBucket</code>, <code key="a2">{BUCKET}</code>],
            [<code key="b">s3:DeleteBucket</code>, <code key="b2">{BUCKET}</code>],
            [<code key="c">s3:GetObject / PutObject / DeleteObject</code>, <code key="c2">{BUCKET}/&lt;key&gt;</code>],
            [<code key="d">s3:DeleteObjectVersion</code>, <code key="d2">{BUCKET}/&lt;key&gt;</code>],
          ],
          caption: "The Service Authorization Reference lists the resource type for every action. When a Deny does nothing, check this first.",
        },
      },
      {
        title: h(FiLock, "When to use Deny"),
        paragraphs: [
          <>
            Most policies need only Allow statements: whatever you don&apos;t allow is already denied. Reach for Deny when you want a rule that holds <em>even if</em> someone later
            adds a generous Allow: &ldquo;this role never deletes&rdquo;, &ldquo;nothing in this account runs outside ap-south-1&rdquo;, &ldquo;no request without TLS&rdquo;.
          </>,
          <>
            The cost is that a Deny is absolute. There is no &ldquo;allow this one exception&rdquo; once a Deny matches — you have to narrow the Deny itself, usually with a
            condition. That&apos;s next.
          </>,
        ],
        callout: <>Troubleshooting an unexpected <code>AccessDenied</code>? The message says whether it was an explicit deny (&ldquo;with an explicit deny in an identity-based policy&rdquo;) or an implicit one, and names the policy type. Read it before guessing.</>,
      },
    ],
    quiz: {
      prompt: <>A role&apos;s policy allows <code>s3:*</code> on <code>arn:aws:s3:::media</code> and <code>arn:aws:s3:::media/*</code>. A second statement denies <code>s3:ListBucket</code> on <code>arn:aws:s3:::media/*</code>. Can the role list the bucket?</>,
      options: [
        "A) No — an explicit deny anywhere in the policy wins over the allow",
        "B) Yes — ListBucket acts on the bucket ARN, so a Deny on media/* never matches",
        "C) No — s3:* does not include ListBucket, which must be allowed on its own",
        "D) Yes — a Deny only counts when it appears before the Allow in the list",
      ],
      answer: <>An explicit deny wins only when it matches the request. <code>ListBucket</code> is a bucket-level action, so its resource is <code>arn:aws:s3:::media</code>; the Deny written against <code>media/*</code> never applies and the <code>s3:*</code> allow stands — the mirror image of the practice bug.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-5": {
    intro: (
      <>
        Trainers sign in to the mobile app with Amazon Cognito, and the app assumes <code>TrainerAppRole</code>. All their boxes live in one table, keyed by trainer identity. The
        role allows <code>Query</code> on that table — so Hau can query Lillie&apos;s partition key just as easily as his own. You can&apos;t write one policy per trainer. You
        can write one policy with a <strong>condition</strong>.
      </>
    ),
    keyTakeaways: [
      <>A <code>Condition</code> makes a statement apply only when the request context matches: who is calling, from where, with what tags, for which keys.</>,
      <><strong>Policy variables</strong> like <code>{"${cognito-identity.amazonaws.com:sub}"}</code> are replaced per request, so one statement serves every trainer.</>,
      <>Multivalued keys (<code>dynamodb:LeadingKeys</code>) need a set operator: <code>ForAllValues:StringEquals</code>. A plain <code>StringEquals</code> is false for any request that carries more than one value.</>,
    ],
    sections: [
      {
        title: h(FiSliders, "The Condition element"),
        paragraphs: [
          <>
            Every request carries a <strong>context</strong>: dozens of key–value facts such as the caller&apos;s ARN, the source IP, whether MFA was used, the time, the tags on the
            caller and on the resource, and service-specific details like which partition keys a DynamoDB call touches. A condition compares a context key with your value using
            an operator.
          </>,
        ],
        codeSnippets: [
          json(
            "Operator → key → value",
            `"Condition": {
  "StringEquals": { "aws:RequestedRegion": "ap-south-1" },
  "Bool":         { "aws:MultiFactorAuthPresent": "true" },
  "IpAddress":    { "aws:SourceIp": "203.0.113.0/24" }
}`
          ),
        ],
        table: {
          headers: ["Operator family", "Examples", "Use for"],
          rows: [
            ["String", "StringEquals, StringLike (wildcards), StringNotEquals", "Most keys: regions, tags, user names, OIDC claims"],
            ["Arn", "ArnLike, ArnEquals", "Keys that hold ARNs: aws:SourceArn, aws:PrincipalArn"],
            ["Bool / Numeric / Date", "Bool, NumericLessThan, DateGreaterThan", "aws:SecureTransport, aws:MultiFactorAuthAge, aws:CurrentTime"],
            ["IpAddress", "IpAddress, NotIpAddress", "aws:SourceIp in CIDR notation"],
            ["Null", "Null", "Whether a key is present at all"],
          ],
          caption: "Blocks under one Condition are ANDed; several values for one key are ORed. Add …IfExists to an operator to let a missing key pass.",
        },
      },
      {
        title: h(FiKey, "Policy variables"),
        paragraphs: [
          <>
            Inside a <code>Resource</code> or a condition value, <code>{"${key}"}</code> is replaced by the request&apos;s value for that key. The simplest is{" "}
            <code>{"${aws:username}"}</code>: a policy that allows <code>s3:GetObject</code> on <code>{"home/${aws:username}/*"}</code> gives every IAM user their own folder with one
            statement. <code>{"${aws:PrincipalTag/team}"}</code> reads a tag on the caller instead (Quest 11).
          </>,
          <>
            The trainers aren&apos;t IAM users. They sign in to the app with Amazon Cognito, which gives each of them a stable identity ID and lets the app assume{" "}
            <code>TrainerAppRole</code> on their behalf. That ID arrives in the request context as <code>cognito-identity.amazonaws.com:sub</code>, so{" "}
            <code>{"${cognito-identity.amazonaws.com:sub}"}</code> means &ldquo;whoever is calling right now&rdquo;. One statement, evaluated with each caller&apos;s own values.
          </>,
          <>
            Variables only work with <code>Version: &quot;2012-10-17&quot;</code>. Under the 2008 language they&apos;re literal text, and the condition quietly never matches.
          </>,
        ],
      },
      {
        title: h(FiLayers, "Row-level access to a DynamoDB table"),
        paragraphs: [
          <>
            DynamoDB adds the partition keys of every request to the context as <code>dynamodb:LeadingKeys</code>. A <code>GetItem</code> has one; a <code>BatchGetItem</code> may name
            dozens. Because the key is <strong>multivalued</strong>, you compare it with a <strong>set operator</strong>: <code>ForAllValues:StringEquals</code> means every key in
            the request must equal the trainer&apos;s own identity.
          </>,
        ],
        codeSnippets: [
          json(
            "Each trainer, only their own items",
            `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      "Resource": "${TABLE}",
      "Condition": {
        "ForAllValues:StringEquals": {
          "dynamodb:LeadingKeys": ["\${cognito-identity.amazonaws.com:sub}"]
        }
      }
    }
  ]
}`
          ),
        ],
        bullets: [
          <>Don&apos;t grant <code>dynamodb:Scan</code> here: a Scan reads every partition, so <code>LeadingKeys</code> can&apos;t limit it.</>,
          <><code>ForAllValues</code> is vacuously true when the key is absent. Every key-based DynamoDB call sets <code>LeadingKeys</code>, so that&apos;s fine here; for other keys, pair it with a <code>Null</code> check.</>,
          <>A single-valued operator (<code>StringEquals</code>) against a multivalued key is <strong>false</strong> as soon as a request carries more than one value. IAM Access Analyzer&apos;s policy validation flags this mistake.</>,
        ],
        callout: <>Conditions are the difference between &ldquo;may read the table&rdquo; and &ldquo;may read their own row of the table&rdquo;. They&apos;re how one policy scales to a million trainers.</>,
      },
    ],
    quiz: {
      prompt: <>Why must the <code>dynamodb:LeadingKeys</code> condition use <code>ForAllValues:StringEquals</code> rather than <code>StringEquals</code>?</>,
      options: [
        "A) ForAllValues is required whenever a condition value is a policy variable",
        "B) StringEquals cannot compare a context key with a Cognito identity in a policy variable",
        "C) LeadingKeys is multivalued, so a set operator decides how its values are compared",
        "D) They behave the same; ForAllValues is the documented style for DynamoDB",
      ],
      answer: <>Multivalued context keys need <code>ForAllValues</code> or <code>ForAnyValue</code>, which say how the request&apos;s several values are compared with yours. With a plain <code>StringEquals</code> the condition is false for any request that carries more than one key — and DynamoDB requires the set operator for <code>LeadingKeys</code>. <code>ForAllValues</code> makes every key in the request match; that&apos;s what keeps a mixed batch out.</>,
    },
  },

  // -------------------------------------------------------------------------
  "quest-6": {
    intro: (
      <>
        Six Pokédex functions need the same table access, so the policy from Quest 3 was pasted into six roles. Three copies have already drifted. A teammate&apos;s shortcut was
        to attach <code>AmazonDynamoDBFullAccess</code> to all of them — one line each, no JSON. Both are the wrong kind of policy for the job.
      </>
    ),
    keyTakeaways: [
      <><strong>Inline</strong> policies live inside one principal. <strong>Managed</strong> policies are standalone objects attached to many principals by ARN.</>,
      <><strong>AWS managed</strong> policies are broad by design and can&apos;t be edited. Use them to get started; move to <strong>customer managed</strong> policies for production.</>,
      <>Managed policies have up to five versions, so you can roll a change back. Per role you can attach 20 by default (adjustable to 25).</>,
    ],
    sections: [
      {
        title: h(FiPackage, "Three kinds of policy"),
        table: {
          headers: ["Kind", "Lives", "Edit it?", "Use it for"],
          rows: [
            ["Inline", "Inside one user, group or role", "Yes — PutRolePolicy replaces it", "A one-off that must be deleted with the role"],
            ["Customer managed", "Your account, with its own ARN", "Yes, with versions", "Anything shared by more than one principal"],
            ["AWS managed", "AWS's account (arn:aws:iam::aws:policy/…)", "No — AWS updates it", "Getting started; job functions like ReadOnlyAccess"],
          ],
          caption: "Size limits: a managed policy is at most 6,144 characters; a role's inline policies together at most 10,240 (whitespace not counted).",
        },
        paragraphs: [
          <>
            Inline policies are easy to lose track of: there is no list of them, only each role&apos;s own. A customer managed policy is a resource you can name, tag, version,
            review and attach anywhere. When six roles need the same access, one managed policy means one place to change it.
          </>,
        ],
      },
      {
        title: h(FiAlertTriangle, "What AmazonDynamoDBFullAccess really grants"),
        paragraphs: [
          <>
            AWS managed policies are written for every customer at once, so they can&apos;t know about your tables. <code>AmazonDynamoDBFullAccess</code> allows every DynamoDB
            action on every table in every Region, plus the CloudWatch, Lambda, DAX and Application Auto Scaling permissions the console needs. For a function that reads one
            table, almost all of that is excess.
          </>,
          <>
            They&apos;re still useful: a <code>ReadOnlyAccess</code> for an auditor, <code>AWSLambdaBasicExecutionRole</code> for logging. AWS&apos;s own advice is to start with them
            and then move toward least privilege with customer managed policies — using last-accessed data to see what was really used.
          </>,
        ],
      },
      {
        title: h(FiCheckCircle, "Create once, attach by ARN"),
        paragraphs: [
          <>
            <code>CreatePolicy</code> returns the new policy&apos;s ARN. <code>AttachRolePolicy</code> links it to a role; the same ARN attaches to the other five. Later,{" "}
            <code>CreatePolicyVersion</code> with <code>SetAsDefault: true</code> changes all six at once, and the previous version stays available for a rollback.
          </>,
        ],
        codeSnippets: [
          js(
            "One policy, many roles",
            `import { AttachRolePolicyCommand, CreatePolicyCommand } from "@aws-sdk/client-iam";

const { Policy } = await client.send(
  new CreatePolicyCommand({ PolicyName: "PokedexTableReadWrite", PolicyDocument: JSON.stringify(policy) })
);

for (const RoleName of ["PokedexApiRole", "PokedexImportRole", "PokedexSearchRole"]) {
  await client.send(new AttachRolePolicyCommand({ RoleName, PolicyArn: Policy.Arn }));
}
// Later: new CreatePolicyVersionCommand({ PolicyArn, PolicyDocument, SetAsDefault: true })
// Keep 5 versions at most — delete an old one before adding a sixth.`
          ),
        ],
        callout: <>Groups do for people what managed policies do for roles: attach the policy to the group, put users in the group. Quest 12 looks at why most accounts now have few IAM users at all.</>,
      },
    ],
    quiz: {
      prompt: <>A teammate wants to narrow <code>AmazonDynamoDBFullAccess</code> to one table by editing it. What happens?</>,
      options: [
        "A) The edit applies in every AWS account that has the policy attached, so AWS blocks most of it",
        "B) IAM creates a new version of the AWS managed policy in your account",
        "C) The edit works, but only the account's root user can save it",
        "D) It can't be edited; you copy it into a customer managed policy and narrow that",
      ],
      answer: <>AWS managed policies belong to AWS and change only when AWS updates them. To narrow one, create a customer managed policy (the console&apos;s &ldquo;copy&rdquo; does exactly this) and attach that instead.</>,
    },
  },
};
