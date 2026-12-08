import { NextResponse } from 'next/server';
import { getCategoryTree, getTopLevelCategoryNames } from '@/lib/category-taxonomy';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const flat = searchParams.get('flat') === '1';

    if (flat) {
      const names = await getTopLevelCategoryNames();
      return NextResponse.json({ success: true, categories: names });
    }

    const tree = await getCategoryTree();
    return NextResponse.json({ success: true, tree });
  } catch (error) {
    console.error('GET /api/categories error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load categories' }, { status: 500 });
  }
}
