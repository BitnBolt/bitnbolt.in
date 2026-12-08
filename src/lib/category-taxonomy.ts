import slugify from 'slugify';
import { connectDB } from '@/lib/db';
import Category from '@/models/Category';

export type CategoryNode = {
  _id: string;
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  children: CategoryNode[];
};

const DEFAULT_TREE: Array<{ name: string; children: string[] }> = [
  {
    name: 'IoT',
    children: ['ESP32 / ESP8266', 'Arduino', 'Raspberry Pi', 'Sensors', 'Modules & Shields'],
  },
  {
    name: 'Custom Made',
    children: ['Firmware', 'PCB Design', 'Enclosures', 'Prototyping'],
  },
  {
    name: 'Industrial',
    children: ['Controllers', 'Gateways', 'Power & Relays', 'Cables & Connectors'],
  },
  {
    name: 'Healthcare',
    children: ['Wearables', 'Monitoring', 'Accessories'],
  },
  {
    name: 'Components',
    children: ['Passive', 'Active', 'Tools'],
  },
];

export function toCategorySlug(name: string, parentSlug?: string | null) {
  const base = slugify(name, { lower: true, strict: true });
  return parentSlug ? `${parentSlug}-${base}` : base;
}

export async function ensureDefaultCategories() {
  await connectDB();
  const count = await Category.countDocuments();
  if (count > 0) return;

  let order = 0;
  for (const parent of DEFAULT_TREE) {
    const parentDoc = await Category.create({
      name: parent.name,
      slug: toCategorySlug(parent.name),
      parentId: null,
      sortOrder: order++,
      isActive: true,
    });
    let childOrder = 0;
    for (const childName of parent.children) {
      await Category.create({
        name: childName,
        slug: toCategorySlug(childName, parentDoc.slug),
        parentId: parentDoc._id,
        sortOrder: childOrder++,
        isActive: true,
      });
    }
  }
}

export async function getCategoryTree(options?: { includeInactive?: boolean }) {
  await ensureDefaultCategories();
  const filter = options?.includeInactive ? {} : { isActive: true };
  const rows = await Category.find(filter).sort({ sortOrder: 1, name: 1 }).lean();

  const nodes = new Map<string, CategoryNode>();
  for (const row of rows) {
    nodes.set(String(row._id), {
      _id: String(row._id),
      name: row.name,
      slug: row.slug,
      parentId: row.parentId ? String(row.parentId) : null,
      sortOrder: row.sortOrder ?? 0,
      isActive: row.isActive !== false,
      children: [],
    });
  }

  const roots: CategoryNode[] = [];
  for (const node of nodes.values()) {
    if (node.parentId && nodes.has(node.parentId)) {
      nodes.get(node.parentId)!.children.push(node);
    } else if (!node.parentId) {
      roots.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortNodes = (list: CategoryNode[]) => {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    list.forEach((n) => sortNodes(n.children));
  };
  sortNodes(roots);
  return roots;
}

export async function getTopLevelCategoryNames() {
  const tree = await getCategoryTree();
  return tree.map((n) => n.name);
}

export async function validateCategoryPair(category: string, subCategory?: string | null) {
  const cat = category.trim();
  if (!cat) return { ok: false as const, message: 'Category is required' };

  await ensureDefaultCategories();
  const parent = await Category.findOne({
    name: cat,
    parentId: null,
    isActive: true,
  }).lean();

  if (!parent) {
    return {
      ok: false as const,
      message: `Unknown category "${cat}". Pick one from the taxonomy list.`,
    };
  }

  const sub = subCategory?.trim();
  if (!sub) {
    return { ok: true as const, category: parent.name, subCategory: undefined };
  }

  const child = await Category.findOne({
    name: sub,
    parentId: parent._id,
    isActive: true,
  }).lean();

  if (!child) {
    return {
      ok: false as const,
      message: `Unknown sub-category "${sub}" for ${parent.name}.`,
    };
  }

  return { ok: true as const, category: parent.name, subCategory: child.name };
}
