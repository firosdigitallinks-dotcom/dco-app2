import { getFallbackSiteData } from "../db/site";
import {
  legacyBlogPath,
  normalizeBlogSlug,
  sanitizeBlogHtml,
  sanitizeBlogText,
} from "./blog-content";
import { categoryUrl } from "./category-url";
import { mutateFallbackState } from "./fallback-store";
import { slugify } from "./links";
import { normalizeTrackingSetting } from "./tracking-codes";

export class FallbackValidationError extends Error {
  status: number;
  field?: string;

  constructor(message: string, status = 400, field?: string) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

function text(value: unknown, max = 5000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function boolean(value: unknown) {
  return value === true || value === 1 || value === "true";
}

function number(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function id(value: unknown) {
  const parsed = text(value, 100);
  return parsed || crypto.randomUUID();
}

function blogText(
  value: unknown,
  label: string,
  maxLength: number,
  required = false,
) {
  if (value === undefined || value === null) {
    if (required) throw new FallbackValidationError(`${label} is required.`);
    return "";
  }
  if (typeof value !== "string") {
    throw new FallbackValidationError(`${label} must be text.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new FallbackValidationError(
      `${label} must be ${maxLength.toLocaleString("en")} characters or fewer.`,
    );
  }
  const sanitized = sanitizeBlogText(trimmed, maxLength);
  if (required && !sanitized) {
    throw new FallbackValidationError(`${label} is required.`);
  }
  return sanitized;
}

function blogBoolean(value: unknown, label: string, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") {
    throw new FallbackValidationError(`${label} must be true or false.`);
  }
  return value;
}

function blogInteger(value: unknown, label: string, fallback = 0) {
  if (value === undefined || value === null || value === "") return fallback;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < -1_000_000 ||
    value > 1_000_000
  ) {
    throw new FallbackValidationError(
      `${label} must be a whole number between -1,000,000 and 1,000,000.`,
    );
  }
  return value;
}

function blogAssetUrl(value: unknown) {
  const url = blogText(value, "Featured image URL", 1_000);
  if (!url) return "";
  if (url.startsWith("/") && !url.startsWith("//")) return url;

  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return url;
    }
  } catch {}
  throw new FallbackValidationError(
    "Featured image URL must be a site path or a complete HTTP(S) URL.",
  );
}

function blogPublishedAt(value: unknown) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 40) {
    throw new FallbackValidationError("Published date is invalid.");
  }
  const candidate = value.trim();
  if (!candidate) return null;
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.valueOf())) {
    throw new FallbackValidationError("Published date is invalid.");
  }
  return parsed.toISOString().slice(0, 19).replace("T", " ");
}

export async function runFallbackAdminAction(
  action: string,
  payload: Record<string, unknown>,
  now: string,
  serializeCatalogEditorial: (blocks: unknown) => string,
): Promise<Response> {
  const current = getFallbackSiteData();

  if (action === "saveProduct") {
    const productId = id(payload.id);
    const name = text(payload.name, 160);
    const sku = text(payload.sku, 80).toUpperCase();
    const categoryId = text(payload.categoryId, 100);
    if (!name || !sku || !categoryId) {
      return Response.json(
        { error: "Product name, SKU and category are required." },
        { status: 400 },
      );
    }
    const existing = current.products.find((p) => p.id === productId);
    const slug = slugify(text(payload.slug, 100) || name);

    await mutateFallbackState((state) => {
      state.deletedProductIds = state.deletedProductIds.filter((x) => x !== productId);
      state.products[productId] = {
        id: productId,
        name,
        slug,
        sku,
        categoryId,
        summary: text(payload.summary, 500),
        description: text(payload.description, 5000),
        imageUrl: text(payload.imageUrl, 1000),
        packSize: text(payload.packSize, 300),
        applications: text(payload.applications, 500),
        featured: boolean(payload.featured),
        eco: boolean(payload.eco),
        status: text(payload.status, 20) === "draft" ? "draft" : "published",
        sortOrder: number(payload.sortOrder),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      state.seoEntries[`product:${productId}`] = {
        key: `product:${productId}`,
        entityType: "product",
        entityId: productId,
        label: name,
        metaTitle: text(payload.metaTitle, 160),
        metaDescription: text(payload.metaDescription, 500),
        keywords: text(payload.keywords, 500),
        canonicalPath: `/product/${slug}.html`,
        ogTitle: text(payload.ogTitle, 160),
        ogDescription: text(payload.ogDescription, 500),
        robotsIndex: boolean(payload.robotsIndex),
        updatedAt: now,
      };
    });
    return Response.json({ ok: true, id: productId });
  }

  if (action === "deleteProduct") {
    const productId = text(payload.id, 100);
    await mutateFallbackState((state) => {
      delete state.products[productId];
      if (!state.deletedProductIds.includes(productId)) {
        state.deletedProductIds.push(productId);
      }
      delete state.seoEntries[`product:${productId}`];
    });
    return Response.json({ ok: true });
  }

  if (action === "saveBlogPost") {
    const suppliedId = blogText(payload.id, "Blog post ID", 100);
    const blogPostId = suppliedId || crypto.randomUUID();
    const title = blogText(payload.title, "Blog title", 500, true);
    const suppliedSlug = blogText(payload.slug, "Blog slug", 300);
    const slug = normalizeBlogSlug(suppliedSlug || title);
    if (!slug) {
      throw new FallbackValidationError(
        "Blog slug must contain at least one letter or number.",
      );
    }

    const status = blogText(payload.status, "Blog status", 20) || "draft";
    if (status !== "draft" && status !== "published") {
      throw new FallbackValidationError(
        "Blog status must be either draft or published.",
      );
    }

    if (typeof payload.bodyHtml !== "string") {
      throw new FallbackValidationError("Blog content must be HTML text.");
    }
    if (payload.bodyHtml.length > 2_000_000) {
      throw new FallbackValidationError(
        "Blog content must be 2,000,000 characters or fewer.",
      );
    }
    const bodyHtml = sanitizeBlogHtml(payload.bodyHtml);
    if (status === "published" && !sanitizeBlogText(bodyHtml, 1)) {
      throw new FallbackValidationError(
        "Published blog posts must include readable content.",
      );
    }

    const duplicate = current.blogs.find(
      (b) => b.id !== blogPostId && (b.slug === slug || b.legacySlug === slug),
    );
    if (duplicate) {
      return Response.json(
        { error: "Another blog post already uses this URL slug.", field: "slug" },
        { status: 409 },
      );
    }

    const existing = current.blogs.find((b) => b.id === blogPostId);
    const excerpt = blogText(payload.excerpt, "Blog excerpt", 1_000);
    const metaTitle =
      blogText(payload.metaTitle, "Meta title", 160) || title.slice(0, 160);
    const metaDescription =
      blogText(payload.metaDescription, "Meta description", 500) || excerpt;
    const robotsIndex =
      status === "published" &&
      blogBoolean(payload.robotsIndex, "Search engine indexing", true);
    const canonicalPath = legacyBlogPath(slug);

    await mutateFallbackState((state) => {
      state.deletedBlogIds = state.deletedBlogIds.filter((x) => x !== blogPostId);
      state.blogs[blogPostId] = {
        id: blogPostId,
        slug,
        legacySlug: existing?.legacySlug || slug,
        sourceUrl: existing?.sourceUrl || `cms:${blogPostId}`,
        sourceHash: existing?.sourceHash || "",
        title,
        excerpt,
        bodyHtml,
        featuredImageUrl: blogAssetUrl(payload.featuredImageUrl),
        imageAlt:
          blogText(payload.imageAlt, "Featured image alternative text", 500) || title,
        author: blogText(payload.author, "Blog author", 255) || "Hygiene Links",
        category: blogText(payload.category, "Blog category", 100) || "Insights",
        tags: blogText(payload.tags, "Blog tags", 2_000),
        publishedAt: blogPublishedAt(payload.publishedAt),
        status,
        featured: blogBoolean(payload.featured, "Featured post"),
        sortOrder: blogInteger(payload.sortOrder, "Sort order"),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      state.seoEntries[`blog:${blogPostId}`] = {
        key: `blog:${blogPostId}`,
        entityType: "blog",
        entityId: blogPostId,
        label: title.slice(0, 255),
        metaTitle,
        metaDescription,
        keywords: blogText(payload.keywords, "SEO keywords", 500),
        canonicalPath,
        ogTitle: blogText(payload.ogTitle, "Open Graph title", 160) || metaTitle,
        ogDescription:
          blogText(payload.ogDescription, "Open Graph description", 500) ||
          metaDescription,
        robotsIndex,
        updatedAt: now,
      };
    });

    return Response.json({ ok: true, id: blogPostId, slug, canonicalPath });
  }

  if (action === "archiveBlogPost") {
    const blogPostId = blogText(payload.id, "Blog post ID", 100, true);
    const existing = current.blogs.find((b) => b.id === blogPostId);
    if (!existing) {
      return Response.json({ error: "Blog post was not found." }, { status: 404 });
    }
    await mutateFallbackState((state) => {
      state.blogs[blogPostId] = {
        ...existing,
        status: "archived",
        featured: false,
        updatedAt: now,
      };
      const existingSeo = current.seoEntries.find(
        (e) => e.key === `blog:${blogPostId}`,
      );
      if (existingSeo) {
        state.seoEntries[`blog:${blogPostId}`] = {
          ...existingSeo,
          robotsIndex: false,
          updatedAt: now,
        };
      }
    });
    return Response.json({ ok: true, id: blogPostId, archived: true });
  }

  if (action === "saveCategory") {
    const categoryId = id(payload.id);
    const name = text(payload.name, 160);
    if (!name) {
      return Response.json(
        { error: "Category name is required." },
        { status: 400 },
      );
    }
    const parentId = text(payload.parentId, 100) || null;
    if (parentId === categoryId) {
      return Response.json(
        { error: "A category cannot be its own parent." },
        { status: 400 },
      );
    }
    const existing = current.categories.find((c) => c.id === categoryId);
    const slug = slugify(text(payload.slug, 100) || name);

    await mutateFallbackState((state) => {
      state.deletedCategoryIds = state.deletedCategoryIds.filter(
        (x) => x !== categoryId,
      );
      state.categories[categoryId] = {
        id: categoryId,
        name,
        slug,
        description: text(payload.description, 2000),
        parentId,
        imageUrl: text(payload.imageUrl, 1000),
        accent: text(payload.accent, 30) || "blue",
        featured: boolean(payload.featured),
        sortOrder: number(payload.sortOrder),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      state.seoEntries[`category:${categoryId}`] = {
        key: `category:${categoryId}`,
        entityType: "category",
        entityId: categoryId,
        label: name,
        metaTitle: text(payload.metaTitle, 160),
        metaDescription: text(payload.metaDescription, 500),
        keywords: text(payload.keywords, 500),
        canonicalPath: categoryUrl(slug),
        ogTitle: text(payload.ogTitle, 160),
        ogDescription: text(payload.ogDescription, 500),
        robotsIndex: boolean(payload.robotsIndex),
        updatedAt: now,
      };
    });
    return Response.json({ ok: true, id: categoryId });
  }

  if (action === "deleteCategory") {
    const categoryId = text(payload.id, 100);
    const hasProducts = current.products.some((p) => p.categoryId === categoryId);
    const hasChildren = current.categories.some((c) => c.parentId === categoryId);
    if (hasProducts || hasChildren) {
      return Response.json(
        {
          error:
            "Move its products and subcategories before deleting this category.",
        },
        { status: 409 },
      );
    }
    await mutateFallbackState((state) => {
      delete state.categories[categoryId];
      if (!state.deletedCategoryIds.includes(categoryId)) {
        state.deletedCategoryIds.push(categoryId);
      }
      delete state.seoEntries[`category:${categoryId}`];
    });
    return Response.json({ ok: true });
  }

  if (action === "saveClientLogo") {
    const clientLogoId = id(payload.id);
    const name = text(payload.name, 160);
    const imageUrl = text(payload.imageUrl, 1000);
    if (!name || !imageUrl) {
      return Response.json(
        { error: "Client name and logo image are required." },
        { status: 400 },
      );
    }
    const existing = current.clientLogos.find((l) => l.id === clientLogoId);
    await mutateFallbackState((state) => {
      state.deletedClientLogoIds = state.deletedClientLogoIds.filter(
        (x) => x !== clientLogoId,
      );
      state.clientLogos[clientLogoId] = {
        id: clientLogoId,
        name,
        imageUrl,
        websiteUrl: text(payload.websiteUrl, 1000),
        market: text(payload.market, 40) || "UAE",
        published: boolean(payload.published),
        sortOrder: number(payload.sortOrder, 100),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
    });
    return Response.json({ ok: true, id: clientLogoId });
  }

  if (action === "deleteClientLogo") {
    const clientLogoId = text(payload.id, 100);
    await mutateFallbackState((state) => {
      delete state.clientLogos[clientLogoId];
      if (!state.deletedClientLogoIds.includes(clientLogoId)) {
        state.deletedClientLogoIds.push(clientLogoId);
      }
    });
    return Response.json({ ok: true });
  }

  if (action === "saveContent") {
    const values = payload.values;
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      return Response.json(
        { error: "Content values are required." },
        { status: 400 },
      );
    }
    await mutateFallbackState((state) => {
      for (const [key, value] of Object.entries(values)) {
        state.content[key] = text(value, 5000);
      }
    });
    return Response.json({ ok: true });
  }

  if (action === "saveCatalogEditorial") {
    const editorialKey = text(payload.key, 191);
    if (!editorialKey) {
      return Response.json(
        { error: "Select a catalog page before saving." },
        { status: 400 },
      );
    }
    const existing = current.catalogEditorials.find((e) => e.key === editorialKey);
    if (!existing) {
      return Response.json(
        { error: "The selected catalog page was not found." },
        { status: 404 },
      );
    }
    const blocksJson = serializeCatalogEditorial(payload.blocks);
    await mutateFallbackState((state) => {
      state.catalogEditorials[editorialKey] = {
        ...existing,
        blocksJson,
        updatedAt: now,
      };
    });
    return Response.json({ ok: true });
  }

  if (action === "saveSettings") {
    const values = payload.values;
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      return Response.json(
        { error: "Setting values are required." },
        { status: 400 },
      );
    }
    await mutateFallbackState((state) => {
      for (const [key, value] of Object.entries(values)) {
        state.settings[key] = normalizeTrackingSetting(key, text(value, 1000));
      }
    });
    return Response.json({ ok: true });
  }

  if (action === "saveSeo") {
    const settings = payload.settings;
    const entries = payload.entries;
    if (
      !settings ||
      typeof settings !== "object" ||
      Array.isArray(settings) ||
      !entries ||
      typeof entries !== "object" ||
      Array.isArray(entries)
    ) {
      return Response.json(
        { error: "SEO settings and page entries are required." },
        { status: 400 },
      );
    }
    await mutateFallbackState((state) => {
      for (const [key, value] of Object.entries(settings)) {
        state.settings[key] = normalizeTrackingSetting(key, text(value, 1000));
      }
      for (const [entryKey, entryValue] of Object.entries(entries)) {
        if (
          !entryValue ||
          typeof entryValue !== "object" ||
          Array.isArray(entryValue)
        ) {
          continue;
        }
        const entry = entryValue as Record<string, unknown>;
        const existing = current.seoEntries.find((e) => e.key === entryKey);
        const entityType = existing?.entityType || (entryKey.includes(":") ? entryKey.split(":")[0] : "page");
        const entityId = existing?.entityId || (entryKey.includes(":") ? entryKey.split(":").slice(1).join(":") : entryKey);
        state.seoEntries[entryKey] = {
          key: entryKey,
          entityType,
          entityId,
          label: existing?.label || entityId,
          metaTitle: text(entry.metaTitle, 255),
          metaDescription: text(entry.metaDescription, 1000),
          keywords: text(entry.keywords, 1000),
          canonicalPath: text(entry.canonicalPath, 500),
          ogTitle: text(entry.ogTitle, 255),
          ogDescription: text(entry.ogDescription, 1000),
          robotsIndex: boolean(entry.robotsIndex),
          updatedAt: now,
        };
      }
    });
    return Response.json({ ok: true });
  }

  if (action === "updateInquiry") {
    const inquiryId = text(payload.id, 100);
    const status = text(payload.status, 20);
    if (!["new", "in_progress", "closed"].includes(status)) {
      return Response.json(
        { error: "Invalid enquiry status." },
        { status: 400 },
      );
    }
    await mutateFallbackState((state) => {
      const target = state.inquiries.find((i) => i.id === inquiryId);
      if (target) target.status = status;
    });
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown CMS action." }, { status: 400 });
}
