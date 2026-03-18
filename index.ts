type GitLabIssue = {
  id: number;
  iid: number;
  title: string;
  state: string;
  web_url: string;
  labels: string[];
};

type GitLabProject = {
  id: number;
  path_with_namespace: string;
};

type GitLabMilestone = {
  id: number;
  iid: number;
  title: string;
  web_url: string;
};

const accessToken = process.env.GITLAB_ACCESS_TOKEN;
const gitlabBaseUrl =
  process.env.GITLAB_BASE_URL || "https://gitlab.int.ennowell.net";
const repo = process.env.GITLAB_REPO_PATH;
const milestoneIdRaw = process.env.GITLAB_MILESTONE_IID;

if (!accessToken) {
  throw new Error("缺少 GITLAB_ACCESS_TOKEN，請確認 .env");
}

if (!repo) {
  throw new Error("缺少 GITLAB_REPO_PATH，請確認 .env");
}

if (!milestoneIdRaw) {
  throw new Error("缺少 GITLAB_MILESTONE_IID，請確認 .env");
}

const milestoneId = Number(milestoneIdRaw);
if (!Number.isInteger(milestoneId) || milestoneId <= 0) {
  throw new Error(`milestone id 不合法: ${milestoneIdRaw}`);
}

async function fetchMilestoneIssues(
  baseUrl: string,
  projectPath: string,
  milestoneIid: number,
  token: string
): Promise<{ issues: GitLabIssue[]; milestone: GitLabMilestone }> {
  const project = await fetchProject(baseUrl, projectPath, token);
  const milestone = await fetchMilestoneByIid(baseUrl, project.id, milestoneIid, token);
  const issues: GitLabIssue[] = [];
  let page = 1;

  while (true) {
    const url =
      `${baseUrl}/api/v4/projects/${project.id}/milestones/${milestone.id}/issues` +
      `?per_page=100&page=${page}`;

    const response = await fetch(url, {
      headers: {
        "PRIVATE-TOKEN": token,
      },
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`GitLab API 錯誤 ${response.status}: ${body}`);
    }

    const pageIssues = (await response.json()) as GitLabIssue[];
    issues.push(...pageIssues);

    const nextPage = response.headers.get("x-next-page");
    if (!nextPage) break;

    const nextPageNumber = Number(nextPage);
    if (!Number.isInteger(nextPageNumber) || nextPageNumber <= 0) break;
    page = nextPageNumber;
  }

  return { issues, milestone };
}

async function fetchProject(
  baseUrl: string,
  projectPath: string,
  token: string
): Promise<GitLabProject> {
  const encodedProjectPath = encodeURIComponent(projectPath);
  const url = `${baseUrl}/api/v4/projects/${encodedProjectPath}`;
  const response = await fetch(url, {
    headers: {
      "PRIVATE-TOKEN": token,
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`查詢 repo 失敗 ${response.status}: ${body}`);
  }

  return (await response.json()) as GitLabProject;
}

async function fetchMilestoneByIid(
  baseUrl: string,
  projectId: number,
  milestoneIid: number,
  token: string
): Promise<GitLabMilestone> {
  const url = `${baseUrl}/api/v4/projects/${projectId}/milestones?iids[]=${milestoneIid}&per_page=1`;
  const response = await fetch(url, {
    headers: {
      "PRIVATE-TOKEN": token,
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`查詢 milestone 失敗 ${response.status}: ${body}`);
  }

  const milestones = (await response.json()) as GitLabMilestone[];
  const milestone = milestones[0];

  if (!milestone) {
    throw new Error(`找不到 milestone iid: ${milestoneIid}`);
  }

  return milestone;
}

function escapeMarkdownLinkText(text: string): string {
  return text.replace(/([\[\]])/g, "\\$1");
}

function toIssueListMarkdown(
  milestone: GitLabMilestone,
  issues: GitLabIssue[]
): string {
  const lines = issues.map((issue) => {
    const checked = issue.state === "closed" ? "x" : " ";
    const title = escapeMarkdownLinkText(issue.title);
    return `- [${checked}] [${title}](${issue.web_url})`;
  });

  const milestoneTitle = escapeMarkdownLinkText(milestone.title);
  const milestoneLine = `[${milestoneTitle}](${milestone.web_url})`;

  return [milestoneLine, "", ...lines, ""].join("\n");
}

const { issues, milestone } = await fetchMilestoneIssues(
  gitlabBaseUrl,
  repo,
  milestoneId,
  accessToken
);

const output = toIssueListMarkdown(milestone, issues);
await Bun.write("output.md", output);
