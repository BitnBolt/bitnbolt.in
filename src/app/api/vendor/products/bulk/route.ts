import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/models/Products';
import { verifyVendorToken, extractTokenFromHeader } from '@/lib/vendor-jwt';
import slugify from 'slugify';
import { validatePricingOrThrow } from '@/lib/product-pricing';

type BulkRow = {
  name?: string;
  description?: string;
  category?: string;
  brand?: string;
  basePrice?: number | string;
  stock?: number | string;
  imageUrl?: string;
  weightGrams?: number | string;
  lengthCm?: number | string;
  widthCm?: number | string;
  heightCm?: number | string;
  minimumOrderQuantity?: number | string;
};

async function uniqueSlug(name: string) {
  let slug = slugify(name, { lower: true });
  let exists = await Product.exists({ slug });
  let counter = 1;
  while (exists) {
    slug = `${slugify(name, { lower: true })}-${counter}`;
    exists = await Product.exists({ slug });
    counter += 1;
  }
  return slug;
}

export async function POST(request: NextRequest) {
  try {
    const token = extractTokenFromHeader(request.headers.get('authorization'));
    if (!token) {
      return NextResponse.json({ success: false, message: 'No token provided' }, { status: 401 });
    }

    const tokenPayload = verifyVendorToken(token);
    if (!tokenPayload) {
      return NextResponse.json({ success: false, message: 'Invalid or expired token' }, { status: 401 });
    }

    const body = await request.json();
    const rows = Array.isArray(body.rows) ? (body.rows as BulkRow[]) : [];
    if (rows.length === 0) {
      return NextResponse.json({ success: false, message: 'No rows provided' }, { status: 400 });
    }
    if (rows.length > 100) {
      return NextResponse.json(
        { success: false, message: 'Maximum 100 products per import' },
        { status: 400 }
      );
    }

    await connectDB();

    const results: Array<{
      row: number;
      success: boolean;
      message: string;
      productId?: string;
    }> = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 1;
      try {
        const name = String(row.name || '').trim();
        const description = String(row.description || '').trim();
        const category = String(row.category || '').trim();
        const brand = String(row.brand || '').trim();
        const basePrice = Number(row.basePrice);
        const stock = Math.max(0, Math.floor(Number(row.stock) || 0));
        const imageUrl = String(row.imageUrl || '').trim();
        const weightGrams = Number(row.weightGrams);
        const lengthCm = Number(row.lengthCm);
        const widthCm = Number(row.widthCm);
        const heightCm = Number(row.heightCm);
        const minimumOrderQuantity = Math.max(
          1,
          Math.floor(Number(row.minimumOrderQuantity) || 1)
        );

        if (!name || !description || !category || !brand) {
          throw new Error('name, description, category, and brand are required');
        }

        const { validateCategoryPair } = await import('@/lib/category-taxonomy');
        const categoryCheck = await validateCategoryPair(
          category,
          row.subCategory ? String(row.subCategory) : undefined
        );
        if (!categoryCheck.ok) {
          throw new Error(categoryCheck.message);
        }
        if (!Number.isFinite(basePrice) || basePrice <= 0) {
          throw new Error('basePrice must be greater than 0');
        }
        if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
          throw new Error('imageUrl must be a public http(s) URL');
        }
        if (!Number.isFinite(weightGrams) || weightGrams <= 0) {
          throw new Error('weightGrams must be greater than 0');
        }
        if (
          !Number.isFinite(lengthCm) ||
          lengthCm <= 0 ||
          !Number.isFinite(widthCm) ||
          widthCm <= 0 ||
          !Number.isFinite(heightCm) ||
          heightCm <= 0
        ) {
          throw new Error('lengthCm, widthCm, and heightCm must be greater than 0');
        }

        const profitMargin = 80;
        const discount = 0;
        const finalPrice = validatePricingOrThrow(basePrice, profitMargin, discount);
        const slug = await uniqueSlug(name);

        const product = new Product({
          name,
          description,
          category: categoryCheck.category,
          subCategory: categoryCheck.subCategory,
          brand,
          basePrice,
          stock,
          minimumOrderQuantity,
          images: [imageUrl],
          shippingInfo: {
            weight: weightGrams,
            dimensions: {
              length: lengthCm,
              width: widthCm,
              height: heightCm,
            },
          },
          slug,
          vendorId: tokenPayload.vendorId,
          profitMargin,
          discount,
          finalPrice,
          isFeatured: false,
          isPublished: false,
          isSuspended: false,
          rating: { average: 0, count: 0 },
          stats: { views: 0, sales: 0 },
        });

        await product.save();
        results.push({
          row: rowNum,
          success: true,
          message: 'Created as draft',
          productId: String(product._id),
        });
      } catch (err) {
        results.push({
          row: rowNum,
          success: false,
          message: err instanceof Error ? err.message : 'Failed to create product',
        });
      }
    }

    const created = results.filter((r) => r.success).length;
    return NextResponse.json({
      success: true,
      created,
      failed: results.length - created,
      results,
    });
  } catch (error) {
    console.error('Bulk product import error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to import products' },
      { status: 500 }
    );
  }
}
