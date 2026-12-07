import fs from "node:fs";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import type {
  BlogPost,
  CatalogEditorial,
  Category,
  ClientLogo,
  ContentBlock,
  Inquiry,
  Product,
  SeoEntry,
  SiteSetting,
} from "../db/site";

export type FallbackCmsState = {
  settings: Record<string, string>;
  content: Record<string, string>;
  seoEntries: Record<string, SeoEntry>;
  products: Record<string, Product>;
  deletedProductIds: string[];
  categories: Record<string, Category>;
  deletedCategoryIds: string[];
  blogs: Record<string, BlogPost>;
  deletedBlogIds: string[];
  clientLogos: Record<string, ClientLogo>;
  deletedClientLogoIds: string[];
  catalogEditorials: Record<string, CatalogEditorial>;
  inquiries: Inquiry[];
};

const EMPTY_STATE: FallbackCmsState = {
  settings: {},
  content: {},
  seoEntries: {},
  products: {},
  deletedProductIds: [],
  categories: {},
  deletedCategoryIds: [],
  blogs: {},
  deletedBlogIds: [],
  clientLogos: {},
  deletedClientLogoIds: [],
  catalogEditorials: {},
  inquiries: [],
};

function stateFilePath() {
  return path.join(process.cwd(), "storage", "cms-state.json");
}

function cloneEmptyState(): FallbackCmsState {
  return {
    settings: {},
    content: {},
    seoEntries: {},
    products: {},
    deletedProductIds: [],
    categories: {},
    deletedCategoryIds: [],
    blogs: {},
    deletedBlogIds: [],
    clientLogos: {},
    deletedClientLogoIds: [],
    catalogEditorials: {},
    inquiries: [],
  };
}

export function readFallbackStateSync(): FallbackCmsState {
  try {
    const file = stateFilePath();
    if (!fs.existsSync(file)) return cloneEmptyState();
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<FallbackCmsState>;
    return {
      settings: parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {},
      content: parsed.content && typeof parsed.content === "object" ? parsed.content : {},
      seoEntries:
        parsed.seoEntries && typeof parsed.seoEntries === "object" ? parsed.seoEntries : {},
      products: parsed.products && typeof parsed.products === "object" ? parsed.products : {},
      deletedProductIds: Array.isArray(parsed.deletedProductIds)
        ? parsed.deletedProductIds
        : [],
      categories:
        parsed.categories && typeof parsed.categories === "object" ? parsed.categories : {},
      deletedCategoryIds: Array.isArray(parsed.deletedCategoryIds)
        ? parsed.deletedCategoryIds
        : [],
      blogs: parsed.blogs && typeof parsed.blogs === "object" ? parsed.blogs : {},
      deletedBlogIds: Array.isArray(parsed.deletedBlogIds) ? parsed.deletedBlogIds : [],
      clientLogos:
        parsed.clientLogos && typeof parsed.clientLogos === "object" ? parsed.clientLogos : {},
      deletedClientLogoIds: Array.isArray(parsed.deletedClientLogoIds)
        ? parsed.deletedClientLogoIds
        : [],
      catalogEditorials:
        parsed.catalogEditorials && typeof parsed.catalogEditorials === "object"
          ? parsed.catalogEditorials
          : {},
      inquiries: Array.isArray(parsed.inquiries) ? parsed.inquiries : [],
    };
  } catch (error) {
    console.warn("Unable to read fallback CMS state:", error);
    return cloneEmptyState();
  }
}

async function writeFallbackState(state: FallbackCmsState) {
  const file = stateFilePath();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o750 });
  await writeFile(file, JSON.stringify(state, null, 2), { mode: 0o640 });
}

export async function mutateFallbackState(
  updater: (state: FallbackCmsState) => void,
): Promise<FallbackCmsState> {
  const state = readFallbackStateSync();
  updater(state);
  await writeFallbackState(state);
  return state;
}

export function getFallbackInquiries(limit = 20): Inquiry[] {
  const state = readFallbackStateSync();
  return [...state.inquiries]
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
    .slice(0, limit);
}

export async function addFallbackInquiry(inquiry: Inquiry) {
  await mutateFallbackState((state) => {
    state.inquiries = [inquiry, ...state.inquiries].slice(0, 200);
  });
}

export async function updateFallbackInquiryStatus(id: string, status: string) {
  await mutateFallbackState((state) => {
    const target = state.inquiries.find((item) => item.id === id);
    if (target) target.status = status;
  });
}

export function mergeFallbackSiteData(base: {
  categories: Category[];
  products: Product[];
  contentBlocks: ContentBlock[];
  catalogEditorials: CatalogEditorial[];
  settings: SiteSetting[];
  seoEntries: SeoEntry[];
  clientLogos: ClientLogo[];
  blogs: BlogPost[];
}) {
  const state = readFallbackStateSync();

  const mergedSettings = base.settings.map((item) =>
    Object.prototype.hasOwnProperty.call(state.settings, item.key)
      ? { ...item, value: state.settings[item.key] }
      : item,
  );
  for (const [key, value] of Object.entries(state.settings)) {
    if (!mergedSettings.some((item) => item.key === key)) {
      mergedSettings.push({
        key,
        value,
        label: key,
        sortOrder: 999,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const mergedContent = base.contentBlocks.map((item) =>
    Object.prototype.hasOwnProperty.call(state.content, item.key)
      ? { ...item, value: state.content[item.key] }
      : item,
  );

  const seoMap = new Map<string, SeoEntry>(base.seoEntries.map((e) => [e.key, e]));
  for (const [key, entry] of Object.entries(state.seoEntries)) {
    const prev = seoMap.get(key);
    seoMap.set(key, prev ? { ...prev, ...entry } : entry);
  }

  const deletedCats = new Set(state.deletedCategoryIds);
  const catMap = new Map<string, Category>();
  for (const cat of base.categories) {
    if (!deletedCats.has(cat.id)) catMap.set(cat.id, cat);
  }
  for (const [id, cat] of Object.entries(state.categories)) {
    if (!deletedCats.has(id)) catMap.set(id, cat);
  }

  const deletedProds = new Set(state.deletedProductIds);
  const prodMap = new Map<string, Product>();
  for (const prod of base.products) {
    if (!deletedProds.has(prod.id)) prodMap.set(prod.id, prod);
  }
  for (const [id, prod] of Object.entries(state.products)) {
    if (!deletedProds.has(id)) prodMap.set(id, prod);
  }

  const deletedBlogs = new Set(state.deletedBlogIds);
  const blogMap = new Map<string, BlogPost>();
  for (const blog of base.blogs) {
    if (!deletedBlogs.has(blog.id)) blogMap.set(blog.id, blog);
  }
  for (const [id, blog] of Object.entries(state.blogs)) {
    if (!deletedBlogs.has(id)) blogMap.set(id, blog);
  }

  const deletedLogos = new Set(state.deletedClientLogoIds);
  const logoMap = new Map<string, ClientLogo>();
  for (const logo of base.clientLogos) {
    if (!deletedLogos.has(logo.id)) logoMap.set(logo.id, logo);
  }
  for (const [id, logo] of Object.entries(state.clientLogos)) {
    if (!deletedLogos.has(id)) logoMap.set(id, logo);
  }

  const edMap = new Map<string, CatalogEditorial>(
    base.catalogEditorials.map((ed) => [ed.key, ed]),
  );
  for (const [key, ed] of Object.entries(state.catalogEditorials)) {
    edMap.set(key, ed);
  }

  const categories = [...catMap.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  const products = [...prodMap.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  const seoEntries = [...seoMap.values()];
  const clientLogos = [...logoMap.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  const blogs = [...blogMap.values()].sort((a, b) => {
    const da = a.publishedAt || "";
    const db = b.publishedAt || "";
    if (da !== db) return db.localeCompare(da);
    return a.sortOrder - b.sortOrder;
  });
  const catalogEditorials = [...edMap.values()].sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    categories,
    products,
    contentBlocks: mergedContent,
    catalogEditorials,
    settings: mergedSettings,
    seoEntries,
    clientLogos,
    blogs,
    content: Object.fromEntries(mergedContent.map((row) => [row.key, row.value])),
    setting: Object.fromEntries(mergedSettings.map((row) => [row.key, row.value])),
    seo: Object.fromEntries(seoEntries.map((entry) => [entry.key, entry])),
  };
}
