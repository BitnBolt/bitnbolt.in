'use client';

import Image from 'next/image';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

type ProductsProps = {
  limit?: number;
  showAllLink?: boolean;
};

type LiveProduct = {
  id: string;
  slug: string;
  name: string;
  category: string;
  image: string;
  description: string;
  price: number;
  inStock: boolean;
  isFeatured: boolean;
};

function formatINR(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export default function Products({ limit = 4, showAllLink = true }: ProductsProps) {
  const [products, setProducts] = useState<LiveProduct[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    async function loadProducts() {
      try {
        setLoading(true);
        const pageSize = typeof limit === 'number' && limit > 0 ? limit : 4;
        let res = await fetch(`/api/products?featured=1&pageSize=${pageSize}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Failed to load products');
        let data = (await res.json()) as {
          items: Array<{
            _id: string;
            slug: string;
            name: string;
            category?: string;
            description?: string;
            images?: string[];
            finalPrice: number;
            stock?: number;
            isFeatured?: boolean;
          }>;
        };

        if (!data.items?.length) {
          res = await fetch(`/api/products?pageSize=${pageSize}`, { signal: controller.signal });
          if (!res.ok) throw new Error('Failed to load products');
          data = await res.json();
        }

        const mapped = (data.items || []).map((p) => ({
          id: p._id,
          slug: p.slug,
          name: p.name,
          category: p.category || 'Product',
          image: p.images?.[0] || '/next.svg',
          description: p.description || '',
          price: formatINR(p.finalPrice),
          inStock: (p.stock ?? 0) > 0,
          isFeatured: Boolean(p.isFeatured),
        }));

        setProducts(mapped);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.error(err);
          setProducts([]);
        }
      } finally {
        setLoading(false);
      }
    }
    loadProducts();
    return () => controller.abort();
  }, [limit]);

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.08 },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 16 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { type: 'spring' as const, stiffness: 100 },
    },
  };

  if (!loading && products.length === 0) {
    return (
      <section id="products" className="py-8 sm:py-12 bg-white relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 text-center">
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#0B1C2D] mb-2 tracking-tight">
            Shop IoT Solutions
          </h2>
          <p className="text-sm sm:text-lg text-gray-500 font-light mb-6">
            Browse our live catalog of electronics and IoT kits.
          </p>
          <Link
            href="/product"
            className="inline-flex px-5 py-2.5 rounded-full bg-[#0B1C2D] text-white text-sm font-medium hover:bg-[#152a3f]"
          >
            Browse all products
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section id="products" className="py-8 sm:py-12 bg-white relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <motion.div
          className="mb-6 sm:mb-12"
          initial={{ opacity: 0, y: -16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.45 }}
        >
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#0B1C2D] mb-1 sm:mb-2 tracking-tight">
            Shop IoT Solutions
          </h2>
          <p className="text-sm sm:text-lg text-gray-500 font-light">
            Featured products from the BitnBolt catalog
          </p>
        </motion.div>

        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-64 rounded-xl bg-gray-100 animate-pulse" />
            ))}
          </div>
        ) : (
          <motion.div
            className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6"
            variants={containerVariants}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: '-40px' }}
          >
            {products.map((product) => (
              <motion.article
                key={product.id}
                variants={itemVariants}
                className="bg-white rounded-xl sm:rounded-lg shadow-sm border border-gray-100 overflow-hidden group flex flex-col"
              >
                <Link href={`/product/${product.slug || product.id}`} className="relative h-36 sm:h-48 overflow-hidden bg-gray-100 block">
                  <Image
                    src={product.image}
                    alt={product.name}
                    width={400}
                    height={300}
                    className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity duration-300"
                  />
                  {product.isFeatured && (
                    <span className="absolute left-2 top-2 rounded-md bg-[#0B1C2D]/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                      Featured
                    </span>
                  )}
                  {!product.inStock && (
                    <span className="absolute right-2 top-2 rounded-md bg-white/90 px-2 py-0.5 text-[10px] font-medium text-gray-700">
                      Out of stock
                    </span>
                  )}
                </Link>

                <div className="p-3 sm:p-5 flex flex-col flex-1">
                  <span className="text-[10px] sm:text-xs font-medium text-[#1E88E5] bg-blue-50 px-2 py-0.5 rounded-full w-fit mb-2">
                    {product.category}
                  </span>

                  <h3 className="text-sm sm:text-lg font-bold text-[#0B1C2D] mb-1.5 sm:mb-2 line-clamp-2">
                    <Link href={`/product/${product.slug || product.id}`}>{product.name}</Link>
                  </h3>

                  <p className="hidden sm:block text-sm text-gray-500 font-light leading-relaxed mb-3 line-clamp-2">
                    {product.description}
                  </p>

                  <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                    <span className="text-sm sm:text-base font-bold text-[#0B1C2D]">
                      ₹{product.price.toLocaleString('en-IN')}
                    </span>
                    <Link
                      href={`/product/${product.slug || product.id}`}
                      className="border border-gray-200 text-[#0B1C2D] py-1.5 sm:py-2 px-2 sm:px-3 rounded-md hover:bg-gray-50 text-xs sm:text-sm font-medium transition-colors"
                    >
                      {product.inStock ? 'View' : 'Details'}
                    </Link>
                  </div>
                </div>
              </motion.article>
            ))}
          </motion.div>
        )}

        {showAllLink && (
          <motion.div
            className="mt-8 sm:mt-12 flex justify-center"
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4 }}
          >
            <Link
              href="/product"
              className="px-5 py-2.5 sm:px-6 sm:py-3 rounded-full bg-white border border-gray-200 text-sm sm:text-base hover:border-gray-300 text-gray-800 font-medium"
            >
              Browse all products
            </Link>
          </motion.div>
        )}
      </div>
    </section>
  );
}
