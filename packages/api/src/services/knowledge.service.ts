import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { logger } from "../lib/logger";
import { isAdminRole } from "../lib/roles";
import sanitizeHtml from "sanitize-html";

const ALLOWED_TAGS = ["p","br","b","i","strong","em","u","s","ul","ol","li",
  "h2","a","code","pre","blockquote","table","thead","tbody",
  "tr","th","td","img","hr","embed"];
const ALLOWED_ATTR: Record<string, string[]> = {
  a:     ["href", "title", "target"],
  img:   ["src", "alt", "width", "height"],
  embed: ["src", "type", "width", "height"],
  th:    ["scope"],
  "*":   [],
};
const STALE_ARTICLE_MESSAGE = "Bài viết đã bị thay đổi bởi người khác. Vui lòng tải lại trước khi thao tác tiếp.";

function parseUpdatedAtPrecondition(updatedAt: string): Date {
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) throw new AppError("Invalid updatedAt", 400);
  return date;
}

export function sanitizeHtmlContent(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTR,
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      h1: "h2",
      h3: "h2",
      h4: "h2",
      th: (_tagName, attribs) => ({
        tagName: "th",
        attribs: { ...attribs, scope: attribs.scope || "col" },
      }),
    },
  });
}

export function buildArticleListWhere(opts: {
  departmentId?: string | null;
  search?: string | null;
  includeUnpublished?: boolean;
  currentUserId?: string | null;
  currentUserRole?: string | null;
}) {
  const publishedWhere = { isPublished: true, isPendingReview: false };
  const isAdmin = isAdminRole(opts.currentUserRole);
  const and: Record<string, unknown>[] = [];
  if (opts.departmentId) and.push({ departmentId: opts.departmentId });

  if (!opts.includeUnpublished || !opts.currentUserId) {
    and.push(publishedWhere);
  } else if (!isAdmin) {
    and.push({ OR: [publishedWhere, { authorId: opts.currentUserId }] });
  }

  if (opts.search?.trim()) {
    const q = opts.search.trim();
    and.push({
      OR: [
        { title:   { contains: q, mode: "insensitive" } },
        { content: { contains: q, mode: "insensitive" } },
      ],
    });
  }

  return and.length ? { AND: and } : {};
}

export async function listArticles(opts: {
  departmentId?: string | null;
  search?: string | null;
  includeUnpublished?: boolean;
  currentUserId?: string | null;
  currentUserRole?: string | null;
}) {
  const where = buildArticleListWhere(opts);
  const isAdmin = isAdminRole(opts.currentUserRole);
  const select = {
    id: true, title: true, content: true, departmentId: true, tags: true,
    views: true, isPublished: true, isPendingReview: true, createdAt: true, updatedAt: true, authorId: true,
    department: { select: { slug: true, displayName: true } },
  };

  if (opts.search?.trim()) {
    const rows = await prisma.knowledgeArticle.findMany({
      where,
      select,
      orderBy: { views: "desc" },
      take:    50,
    });
    return rows.map((article) => withArticleCapabilities(article, opts.currentUserId, isAdmin));
  }

  const rows = await prisma.knowledgeArticle.findMany({
    where,
    select,
    orderBy: [{ views: "desc" }, { createdAt: "desc" }],
    take:    100,
  });
  return rows.map((article) => withArticleCapabilities(article, opts.currentUserId, isAdmin));
}

function withArticleCapabilities<T extends { authorId: string | null }>(article: T, currentUserId?: string | null, isAdmin = false) {
  const { authorId: _authorId, ...safeArticle } = article;
  const canEdit = isAdmin || (!!currentUserId && !!article.authorId && article.authorId === currentUserId);
  return { ...safeArticle, canEdit, canSubmitReview: canEdit && !isAdmin };
}

export async function getArticle(id: string, currentUserId?: string | null, currentUserRole?: string | null) {
  const article = await prisma.knowledgeArticle.findUnique({ where: { id } });
  if (!article) throw new AppError("Article not found", 404);
  const isAdmin = isAdminRole(currentUserRole);
  const canRead = (article.isPublished && !article.isPendingReview) || isAdmin || article.authorId === currentUserId;
  if (!canRead) {
    throw new AppError("Article not found", 404);
  }
  // Read-side view counting must not mutate updatedAt, which is the content concurrency token.
  prisma.$executeRaw`UPDATE "knowledge_articles" SET "views" = "views" + 1 WHERE "id" = ${id}`.catch((err) => {
    logger.warn({ err, articleId: id }, "knowledge_view_increment_failed");
  });
  return withArticleCapabilities(article, currentUserId, isAdmin);
}

export async function createArticle(authorId: string, data: {
  title: string;
  content: string;
  departmentId?: string | null;
  tags?: string[];
  isPublished?: boolean;
  isPendingReview?: boolean;
}) {
  return prisma.knowledgeArticle.create({
    data: {
      title:        data.title,
      content:      sanitizeHtmlContent(data.content),
      departmentId: data.departmentId ?? null,
      tags:         data.tags ?? [],
      isPublished:  data.isPublished ?? false,
      isPendingReview: data.isPendingReview ?? false,
      authorId,
    },
  });
}

export async function updateArticle(id: string, actorId: string, isAdmin: boolean, updatedAt: string, data: {
  title?: string;
  content?: string;
  departmentId?: string | null;
  tags?: string[];
  isPublished?: boolean;
  isPendingReview?: boolean;
}) {
  const expectedUpdatedAt = parseUpdatedAtPrecondition(updatedAt);
  const article = await prisma.knowledgeArticle.findUnique({ where: { id } });
  if (!article) throw new AppError("Article not found", 404);
  if (!isAdmin && article.authorId !== actorId) throw new AppError("Forbidden", 403);
  const result = await prisma.knowledgeArticle.updateMany({
    where: { id, updatedAt: expectedUpdatedAt, ...(!isAdmin && { authorId: actorId }) },
    data:  {
      ...data,
      ...("content" in data && { content: sanitizeHtmlContent(data.content ?? "") }),
    },
  });
  if (result.count !== 1) throw new AppError(STALE_ARTICLE_MESSAGE, 409);
  return prisma.knowledgeArticle.findUniqueOrThrow({ where: { id } });
}

export async function deleteArticle(id: string, updatedAt: string) {
  const expectedUpdatedAt = parseUpdatedAtPrecondition(updatedAt);
  const article = await prisma.knowledgeArticle.findUnique({ where: { id } });
  if (!article) throw new AppError("Article not found", 404);
  const result = await prisma.knowledgeArticle.deleteMany({ where: { id, updatedAt: expectedUpdatedAt } });
  if (result.count !== 1) throw new AppError(STALE_ARTICLE_MESSAGE, 409);
}
