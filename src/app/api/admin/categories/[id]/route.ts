import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Category from '@/models/Category';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageProducts } from '@/lib/admin-rbac';
import { toCategorySlug } from '@/lib/category-taxonomy';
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

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireProductsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });
    }

    const category = await Category.findById(id);
    if (!category) {
      return NextResponse.json({ success: false, message: 'Category not found' }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      category.name = body.name.trim();
      const parent = category.parentId
        ? await Category.findById(category.parentId).select('slug')
        : null;
      let slug = toCategorySlug(category.name, parent?.slug || null);
      let n = 1;
      while (await Category.exists({ slug, _id: { $ne: category._id } })) {
        slug = `${toCategorySlug(category.name, parent?.slug || null)}-${n++}`;
      }
      category.slug = slug;
    }
    if (typeof body.sortOrder === 'number') category.sortOrder = body.sortOrder;
    if (typeof body.isActive === 'boolean') category.isActive = body.isActive;

    await category.save();

    auditAsync({
      admin,
      action: 'category.update',
      resourceType: 'category',
      resourceId: String(category._id),
      summary: `Updated category ${category.name}`,
      meta: {
        name: category.name,
        slug: category.slug,
        sortOrder: category.sortOrder,
        isActive: category.isActive,
      },
      request,
    });

    return NextResponse.json({
      success: true,
      category: {
        _id: String(category._id),
        name: category.name,
        slug: category.slug,
        parentId: category.parentId ? String(category.parentId) : null,
        sortOrder: category.sortOrder,
        isActive: category.isActive,
      },
    });
  } catch (error) {
    console.error('Admin categories PATCH error:', error);
    return NextResponse.json({ success: false, message: 'Failed to update category' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireProductsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });
    }

    const category = await Category.findById(id);
    if (!category) {
      return NextResponse.json({ success: false, message: 'Category not found' }, { status: 404 });
    }

    const childCount = await Category.countDocuments({ parentId: category._id });
    if (childCount > 0) {
      return NextResponse.json(
        { success: false, message: 'Deactivate or remove sub-categories first' },
        { status: 400 }
      );
    }

    // Soft-delete to avoid breaking product filters that store names
    category.isActive = false;
    await category.save();

    auditAsync({
      admin,
      action: 'category.deactivate',
      resourceType: 'category',
      resourceId: String(category._id),
      summary: `Deactivated category ${category.name}`,
      meta: { name: category.name, slug: category.slug },
      request,
    });

    return NextResponse.json({ success: true, message: 'Category deactivated' });
  } catch (error) {
    console.error('Admin categories DELETE error:', error);
    return NextResponse.json({ success: false, message: 'Failed to delete category' }, { status: 500 });
  }
}
