import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Category from '@/models/Category';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageProducts } from '@/lib/admin-rbac';
import { getCategoryTree, toCategorySlug } from '@/lib/category-taxonomy';
import { auditAsync } from '@/lib/admin-audit';
import mongoose from 'mongoose';

async function requireProductsAdmin(request: NextRequest) {
  const token = extractTokenFromHeader(request.headers.get('authorization'));
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (!canManageProducts(payload)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_products permission required' },
        { status: 403 }
      ),
    };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId);
  if (!admin || !admin.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { admin };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireProductsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const tree = await getCategoryTree({ includeInactive: true });
    return NextResponse.json({ success: true, tree });
  } catch (error) {
    console.error('Admin categories GET error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load categories' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireProductsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length < 2) {
      return NextResponse.json({ success: false, message: 'Name is required' }, { status: 400 });
    }

    let parentId: mongoose.Types.ObjectId | null = null;
    let parentSlug: string | null = null;
    if (body.parentId) {
      if (!mongoose.Types.ObjectId.isValid(String(body.parentId))) {
        return NextResponse.json({ success: false, message: 'Invalid parentId' }, { status: 400 });
      }
      const parent = await Category.findById(body.parentId);
      if (!parent || parent.parentId) {
        return NextResponse.json(
          { success: false, message: 'Parent must be an existing top-level category' },
          { status: 400 }
        );
      }
      parentId = parent._id;
      parentSlug = parent.slug;
    }

    let slug = toCategorySlug(name, parentSlug);
    let n = 1;
    while (await Category.exists({ slug })) {
      slug = `${toCategorySlug(name, parentSlug)}-${n++}`;
    }

    const siblingFilter = { parentId: parentId || null };
    const last = await Category.findOne(siblingFilter).sort({ sortOrder: -1 }).select('sortOrder');
    const sortOrder =
      typeof body.sortOrder === 'number' ? body.sortOrder : (last?.sortOrder ?? -1) + 1;

    const category = await Category.create({
      name,
      slug,
      parentId,
      sortOrder,
      isActive: body.isActive !== false,
    });

    auditAsync({
      admin,
      action: 'category.create',
      resourceType: 'category',
      resourceId: String(category._id),
      summary: `Created category ${name}${parentSlug ? ` under ${parentSlug}` : ''}`,
      meta: { name, slug, parentId: parentId ? String(parentId) : null },
      request,
    });

    return NextResponse.json(
      {
        success: true,
        category: {
          _id: String(category._id),
          name: category.name,
          slug: category.slug,
          parentId: category.parentId ? String(category.parentId) : null,
          sortOrder: category.sortOrder,
          isActive: category.isActive,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Admin categories POST error:', error);
    return NextResponse.json({ success: false, message: 'Failed to create category' }, { status: 500 });
  }
}
