import mongoose from 'mongoose';
import { calculateFinalPrice, isValidCustomerPrice } from '@/lib/product-pricing';
import { sumActiveVariantStock } from '@/lib/product-variants';

export interface IProductVariant {
    _id: mongoose.Types.ObjectId;
    sku: string;
    attributes: Map<string, string> | Record<string, string>;
    basePrice?: number;
    stock: number;
    images: string[];
    isActive: boolean;
}

export interface IProductOption {
    name: string;
    values: string[];
}

export interface IProduct extends mongoose.Document {
    name: string;
    slug: string;
    description: string;
    category: string;
    subCategory?: string;
    brand: string;
    whatsInTheBox: string[];
    aboutItem: string[];
    features: Array<{
        key: string;
        value: string;
    }>;
    images: string[];
    basePrice: number;          // Price set by vendor
    profitMargin: number;       // Percentage markup (default 80%)
    discount: number;           // Percentage discount (default 0%)
    finalPrice: number;         // Calculated price after margin and discount
    stock: number;
    minimumOrderQuantity: number;
    tags: string[];
    vendorId: mongoose.Types.ObjectId;  // References Vendor
    /** Option axes used to build the SKU matrix, e.g. Color / Size */
    options: IProductOption[];
    /** Embedded sellable SKUs. Empty = simple product using top-level stock/price. */
    variants: IProductVariant[];
    rating: {
        average: number;
        count: number;
    };
    specifications: Array<{
        key: string;
        value: string;
    }>;
    isFeatured: boolean;
    isPublished: boolean;       // Vendor can save as draft
    isSuspended: boolean;       // Admin can suspend product
    suspensionReason?: string;
    returnPolicy: {
        isReturnable: boolean;
        returnWindow: number;   // Number of days
        returnConditions: string[];
    };
    replacePolicy: {
        isReplaceable: boolean;
        replaceWindow: number;   // Number of days
        replaceConditions: string[];
    };
    shippingInfo: {
        weight: number;         // in grams
        dimensions: {
            length: number;     // in cm
            width: number;      // in cm
            height: number;     // in cm
        };
    };
    seo: {
        metaTitle?: string;
        metaDescription?: string;
        keywords: string[];
    };
    stats: {
        views: number;
        sales: number;
        lastSold?: Date;
    };
    createdAt: Date;
    updatedAt: Date;
}

const productSchema = new mongoose.Schema<IProduct>({
    name: {
        type: String,
        required: [true, 'Product name is required'],
        trim: true,
    },
    slug: {
        type: String,
        required: true,
    },
    description: {
        type: String,
        required: [true, 'Product description is required'],
    },
    whatsInTheBox: [{
        type: String,
        trim: true,
    }],
    aboutItem: [{
        type: String,
        trim: true,
    }],
    features: [{
        key: { type: String, trim: true },
        value: { type: String, trim: true },
    }],
    images: [{
        type: String,
        required: [true, 'At least one product image is required'],
    }],
    basePrice: {
        type: Number,
        required: [true, 'Base price is required'],
        min: [0, 'Base price cannot be negative'],
    },
    profitMargin: {
        type: Number,
        default: 80,  // 80% markup by default
        min: [0, 'Profit margin cannot be negative'],
        max: [500, 'Profit margin cannot exceed 500%'],
    },
    discount: {
        type: Number,
        default: 0,
        min: [0, 'Discount cannot be negative'],
        max: [100, 'Discount cannot exceed 100%'],
    },
    finalPrice: {
        type: Number,
        required: true,
    },
    category: {
        type: String,
        required: [true, 'Category is required'],
    },
    subCategory: {
        type: String,
    },
    brand: {
        type: String,
        required: [true, 'Brand is required'],
    },
    stock: {
        type: Number,
        required: [true, 'Stock quantity is required'],
        min: [0, 'Stock cannot be negative'],
    },
    minimumOrderQuantity: {
        type: Number,
        default: 1,
        min: [1, 'Minimum order quantity must be at least 1'],
    },
    tags: [{
        type: String,
    }],
    vendorId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Vendor',
        required: [true, 'Vendor ID is required'],
    },
    options: [{
        name: { type: String, trim: true, required: true },
        values: [{ type: String, trim: true }],
    }],
    variants: [{
        sku: { type: String, trim: true, required: true },
        attributes: {
            type: Map,
            of: String,
            default: {},
        },
        basePrice: {
            type: Number,
            min: [0, 'Variant base price cannot be negative'],
        },
        stock: {
            type: Number,
            required: true,
            min: [0, 'Variant stock cannot be negative'],
            default: 0,
        },
        images: [{ type: String }],
        isActive: {
            type: Boolean,
            default: true,
        },
    }],
    rating: {
        average: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
        },
        count: {
            type: Number,
            default: 0,
        }
    },
    specifications: [{
        key: { type: String, trim: true },
        value: { type: String, trim: true },
    }],
    isFeatured: {
        type: Boolean,
        default: false,
    },
    isPublished: {
        type: Boolean,
        default: false,
    },
    isSuspended: {
        type: Boolean,
        default: false,
    },
    suspensionReason: {
        type: String,
    },
    returnPolicy: {
        isReturnable: {
            type: Boolean,
            default: true,
        },
        returnWindow: {
            type: Number,
            default: 7,  // 7 days by default
        },
        returnConditions: [{
            type: String,
        }],
    },
    replacePolicy: {
        isReplaceable: {
            type: Boolean,
            default: false,
        },
        replaceWindow: {
            type: Number,
            default: 7,  // 7 days by default
        },
        replaceConditions: [{
            type: String,
        }],
    },
    shippingInfo: {
        weight: {
            type: Number,
            required: [true, 'Product weight is required'],
        },
        dimensions: {
            length: {
                type: Number,
                required: [true, 'Product length is required'],
            },
            width: {
                type: Number,
                required: [true, 'Product width is required'],
            },
            height: {
                type: Number,
                required: [true, 'Product height is required'],
            },
        },
    },
    seo: {
        metaTitle: String,
        metaDescription: String,
        keywords: [{
            type: String,
        }],
    },
    stats: {
        views: {
            type: Number,
            default: 0,
        },
        sales: {
            type: Number,
            default: 0,
        },
        lastSold: Date,
    },
    createdAt: {
        type: Date,
        default: () => {
            const now = new Date();
            return new Date(now.getTime() + (5.5 * 60 * 60 * 1000)); // Add 5.5 hours for IST
        }
    },
    updatedAt: {
        type: Date,
        default: () => {
            const now = new Date();
            return new Date(now.getTime() + (5.5 * 60 * 60 * 1000)); // Add 5.5 hours for IST
        }
    },
}, {
    timestamps: false  // Disable automatic timestamps
});

// Middleware to calculate final price before saving
productSchema.pre('save', function(next) {
    this.finalPrice = calculateFinalPrice(this.basePrice, this.profitMargin, this.discount);

    if (!isValidCustomerPrice(this.basePrice, this.profitMargin, this.discount)) {
        return next(new Error(
            `Final price (₹${this.finalPrice}) must be greater than base price (₹${this.basePrice}). Reduce discount or increase margin.`
        ));
    }

    if (Array.isArray(this.variants) && this.variants.length > 0) {
        for (const variant of this.variants) {
            const override = Number(variant.basePrice);
            if (Number.isFinite(override) && override > 0) {
                if (!isValidCustomerPrice(override, this.profitMargin, this.discount)) {
                    return next(new Error(
                        `Variant ${variant.sku}: final price must stay above base ₹${override}. Reduce discount or increase margin.`
                    ));
                }
            }
        }
        this.stock = sumActiveVariantStock(this.variants);
    }

    const now = new Date();
    this.updatedAt = new Date(now.getTime() + (5.5 * 60 * 60 * 1000)); // Add 5.5 hours for IST
    next();
});
// Indexes for better search performance
productSchema.index({ name: 'text', description: 'text', tags: 'text' });
productSchema.index({ slug: 1 }, { unique: true });
productSchema.index({ category: 1, subCategory: 1 });
productSchema.index({ vendorId: 1 });
productSchema.index({ 'variants.sku': 1 });
productSchema.index({ isFeatured: 1 });
productSchema.index({ isPublished: 1, isSuspended: 1 });

const Product = mongoose.models.Product || mongoose.model<IProduct>('Product', productSchema);

export default Product;
