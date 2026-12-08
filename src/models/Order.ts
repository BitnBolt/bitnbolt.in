import mongoose from 'mongoose';
import './Products';
import './User';

export interface IOrder extends mongoose.Document {
    orderId: string;  // Custom order ID (e.g., BB-2024-0001)
    userId: mongoose.Types.ObjectId;
    items: Array<{
        productId: mongoose.Types.ObjectId;
        vendorId: mongoose.Types.ObjectId;
        quantity: number;
        basePrice: number;
        profitMargin: number;
        discount: number;
        finalPrice: number;
        variantId?: mongoose.Types.ObjectId;
        sku?: string;
        variantAttributes?: Record<string, string>;
    }>;
    shippingAddress: {
        fullName: string;
        phoneNumber: string;
        addressLine1: string;
        addressLine2?: string;
        city: string;
        state: string;
        pincode: string;
        landmark?: string;
    };
    billingAddress: {
        fullName: string;
        phoneNumber: string;
        addressLine1: string;
        addressLine2?: string;
        city: string;
        state: string;
        pincode: string;
        landmark?: string;
    };
    paymentDetails: {
        method: 'cod' | 'online';
        status: 'pending' | 'paid' | 'failed' | 'refunded';
        transactionId?: string;
        paidAt?: Date;
        cashfreeOrderId?: string;
        cashfreePaymentId?: string;
        cashfreePaymentSessionId?: string;
        /** @deprecated Legacy Razorpay fields retained for old orders */
        razorpayOrderId?: string;
        razorpayPaymentId?: string;
        razorpaySignature?: string;
        gatewayResponse?: Record<string, unknown>;
    };
    orderSummary: {
        itemsTotal: number;      // Sum of all items' finalPrice * quantity
        shippingCharge: number;
        tax: number;
        discount?: number;
        couponCode?: string;
        totalAmount: number;     // itemsTotal + shippingCharge + tax - discount
    };
    status: 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'returned';
    statusHistory: Array<{
        status: string;
        comment?: string;
        updatedBy?: string;
        timestamp: Date;
    }>;
    deliveryDetails: {
        provider?: string;       // Shipping partner name
        trackingId?: string;
        expectedDeliveryDate?: Date;
        actualDeliveryDate?: Date;
        // Legacy fields for backward compatibility
        shiprocketOrderId?: string;
        shiprocketShipmentId?: string;
        awbCode?: string;
        courierName?: string;
        courierCompanyId?: string;
        // Multi-vendor shipment support
        vendorShipments?: Array<{
            vendorId: mongoose.Types.ObjectId;
            warehouseId?: string;
            provider?: 'shiprocket' | 'delhivery';
            shiprocketOrderId?: string;
            shiprocketShipmentId?: string;
            awbCode?: string;
            courierName?: string;
            courierCompanyId?: string;
            shiprocketStatus?: 'pending' | 'created' | 'shipped' | 'delivered' | 'failed';
            status?: 'pending' | 'created' | 'pickup_scheduled' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'rto' | 'cancelled' | 'failed';
            events?: Array<{
                status: string;
                activity?: string;
                location?: string;
                time?: Date;
                raw?: Record<string, unknown>;
            }>;
            documents?: {
                label?: string;
                invoice?: string;
                manifest?: string;
            };
            shiprocketResponse?: Record<string, unknown>;
            createdAt?: Date;
            updatedAt?: Date;
        }>;
        /** Provider-agnostic shipments (preferred). Mirrored with vendorShipments during transition. */
        shipments?: Array<{
            vendorId: mongoose.Types.ObjectId;
            warehouseId?: string;
            provider: 'shiprocket' | 'delhivery';
            providerOrderId?: string;
            providerShipmentId?: string;
            awb?: string;
            courierName?: string;
            courierId?: string;
            status: 'pending' | 'created' | 'pickup_scheduled' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'rto' | 'cancelled' | 'failed';
            events?: Array<{
                status: string;
                activity?: string;
                location?: string;
                time?: Date;
                raw?: Record<string, unknown>;
            }>;
            documents?: {
                label?: string;
                invoice?: string;
                manifest?: string;
            };
            providerResponse?: Record<string, unknown>;
            createdAt?: Date;
            updatedAt?: Date;
        }>;
        deliveryCosts?: Array<{
            vendorId: mongoose.Types.ObjectId;
            provider?: 'shiprocket' | 'delhivery';
            courierName: string;
            rate: number;
            estimatedDays: string;
            codAvailable: boolean;
            courierId: number | string;
            rating: number;
            deliveryPerformance: number;
            realtimeTracking: string;
            podAvailable: string;
            etd: string;
            etdHours: number;
            isRecommended: boolean;
            freightCharge: number;
            codCharges: number;
            coverageCharges: number;
            otherCharges: number;
        }>;
        totalShippingCost?: number;
        shiprocketStatus?: 'pending' | 'created' | 'shipped' | 'delivered' | 'failed';
        shiprocketResponse?: Record<string, unknown>;
    };
    cancellation?: {
        reason: string;
        requestedBy: 'user' | 'vendor' | 'admin';
        requestedAt: Date;
        status: 'pending' | 'approved' | 'rejected';
        processedAt?: Date;
        refundStatus?: 'pending' | 'processed' | 'completed';
    };
    return?: {
        reason: string;
        requestedAt: Date;
        status: 'pending' | 'approved' | 'rejected';
        processedAt?: Date;
        pickupDate?: Date;
        receivedDate?: Date;
        refundStatus?: 'pending' | 'processed' | 'completed';
    };
    invoice?: {
        number: string;
        url: string;
        generatedAt: Date;
    };
    /** Opaque token so guests can view / verify payment without a session */
    guestAccessToken?: string;
    createdAt: Date;
    updatedAt: Date;
}

const orderSchema = new mongoose.Schema<IOrder>({
    orderId: {
        type: String,
        required: true,
        unique: true,
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
    },
    items: [{
        productId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Product',
            required: true,
        },
        vendorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Vendor',
            required: true,
        },
        quantity: {
            type: Number,
            required: true,
            min: 1,
        },
        basePrice: {
            type: Number,
            required: true,
        },
        profitMargin: {
            type: Number,
            required: true,
        },
        discount: {
            type: Number,
            required: true,
        },
        finalPrice: {
            type: Number,
            required: true,
        },
        variantId: {
            type: mongoose.Schema.Types.ObjectId,
        },
        sku: {
            type: String,
            trim: true,
        },
        variantAttributes: {
            type: Map,
            of: String,
        },
    }],
    shippingAddress: {
        fullName: {
            type: String,
            required: true,
        },
        phoneNumber: {
            type: String,
            required: true,
        },
        addressLine1: {
            type: String,
            required: true,
        },
        addressLine2: String,
        city: {
            type: String,
            required: true,
        },
        state: {
            type: String,
            required: true,
        },
        pincode: {
            type: String,
            required: true,
        },
        landmark: String,
    },
    billingAddress: {
        fullName: {
            type: String,
            required: true,
        },
        phoneNumber: {
            type: String,
            required: true,
        },
        addressLine1: {
            type: String,
            required: true,
        },
        addressLine2: String,
        city: {
            type: String,
            required: true,
        },
        state: {
            type: String,
            required: true,
        },
        pincode: {
            type: String,
            required: true,
        },
        landmark: String,
    },
    paymentDetails: {
        method: {
            type: String,
            enum: ['cod', 'online'],
            required: true,
        },
        status: {
            type: String,
            enum: ['pending', 'paid', 'failed', 'refunded'],
            default: 'pending',
        },
        transactionId: String,
        paidAt: Date,
        cashfreeOrderId: String,
        cashfreePaymentId: String,
        cashfreePaymentSessionId: String,
        // Legacy Razorpay fields retained for historical orders
        razorpayOrderId: String,
        razorpayPaymentId: String,
        razorpaySignature: String,
        gatewayResponse: mongoose.Schema.Types.Mixed,
    },
    orderSummary: {
        itemsTotal: {
            type: Number,
            required: true,
        },
        shippingCharge: {
            type: Number,
            required: true,
        },
        tax: {
            type: Number,
            required: true,
        },
        discount: {
            type: Number,
            default: 0,
            min: 0,
        },
        couponCode: String,
        totalAmount: {
            type: Number,
            required: true,
        },
    },
    status: {
        type: String,
        enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'],
        default: 'pending',
    },
    statusHistory: [{
        status: {
            type: String,
            required: true,
        },
        comment: String,
        updatedBy: String,
        timestamp: {
            type: Date,
            default: () => {
                const now = new Date();
                return new Date(now.getTime() + (5.5 * 60 * 60 * 1000)); // Add 5.5 hours for IST
            }
        },
    }],
    deliveryDetails: {
        provider: String,
        trackingId: String,
        expectedDeliveryDate: Date,
        actualDeliveryDate: Date,
        // Legacy fields for backward compatibility
        shiprocketOrderId: String,
        shiprocketShipmentId: String,
        awbCode: String,
        courierName: String,
        courierCompanyId: String,
        // Multi-vendor shipment support
        vendorShipments: [{
            vendorId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Vendor',
                required: true,
            },
            warehouseId: String,
            provider: {
                type: String,
                enum: ['shiprocket', 'delhivery'],
                default: 'shiprocket',
            },
            shiprocketOrderId: String,
            shiprocketShipmentId: String,
            awbCode: String,
            courierName: String,
            courierCompanyId: String,
            shiprocketStatus: {
                type: String,
                enum: ['pending', 'created', 'shipped', 'delivered', 'failed'],
                default: 'pending',
            },
            status: {
                type: String,
                enum: ['pending', 'created', 'pickup_scheduled', 'in_transit', 'out_for_delivery', 'delivered', 'rto', 'cancelled', 'failed'],
                default: 'pending',
            },
            events: [{
                status: String,
                activity: String,
                location: String,
                time: Date,
                raw: mongoose.Schema.Types.Mixed,
            }],
            documents: {
                label: String,
                invoice: String,
                manifest: String,
            },
            shiprocketResponse: mongoose.Schema.Types.Mixed,
            createdAt: {
                type: Date,
                default: Date.now,
            },
            updatedAt: {
                type: Date,
                default: Date.now,
            },
        }],
        shipments: [{
            vendorId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Vendor',
                required: true,
            },
            warehouseId: String,
            provider: {
                type: String,
                enum: ['shiprocket', 'delhivery'],
                required: true,
            },
            providerOrderId: String,
            providerShipmentId: String,
            awb: String,
            courierName: String,
            courierId: String,
            status: {
                type: String,
                enum: ['pending', 'created', 'pickup_scheduled', 'in_transit', 'out_for_delivery', 'delivered', 'rto', 'cancelled', 'failed'],
                default: 'pending',
            },
            events: [{
                status: String,
                activity: String,
                location: String,
                time: Date,
                raw: mongoose.Schema.Types.Mixed,
            }],
            documents: {
                label: String,
                invoice: String,
                manifest: String,
            },
            providerResponse: mongoose.Schema.Types.Mixed,
            createdAt: { type: Date, default: Date.now },
            updatedAt: { type: Date, default: Date.now },
        }],
        deliveryCosts: [{
            vendorId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Vendor',
            },
            provider: {
                type: String,
                enum: ['shiprocket', 'delhivery'],
            },
            courierName: String,
            rate: Number,
            estimatedDays: String,
            codAvailable: Boolean,
            courierId: mongoose.Schema.Types.Mixed,
            rating: Number,
            deliveryPerformance: Number,
            realtimeTracking: String,
            podAvailable: String,
            etd: String,
            etdHours: Number,
            isRecommended: Boolean,
            freightCharge: Number,
            codCharges: Number,
            coverageCharges: Number,
            otherCharges: Number,
        }],
        totalShippingCost: Number,
        shiprocketStatus: {
            type: String,
            enum: ['pending', 'created', 'shipped', 'delivered', 'failed'],
            default: 'pending',
        },
        shiprocketResponse: mongoose.Schema.Types.Mixed,
    },
    cancellation: {
        reason: String,
        requestedBy: {
            type: String,
            enum: ['user', 'vendor', 'admin'],
        },
        requestedAt: Date,
        status: {
            type: String,
            enum: ['pending', 'approved', 'rejected'],
        },
        processedAt: Date,
        refundStatus: {
            type: String,
            enum: ['pending', 'processed', 'completed'],
        },
    },
    return: {
        reason: String,
        requestedAt: Date,
        status: {
            type: String,
            enum: ['pending', 'approved', 'rejected'],
        },
        processedAt: Date,
        pickupDate: Date,
        receivedDate: Date,
        refundStatus: {
            type: String,
            enum: ['pending', 'processed', 'completed'],
        },
    },
    invoice: {
        number: String,
        url: String,
        generatedAt: Date,
    },
    guestAccessToken: {
        type: String,
        index: true,
        sparse: true,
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
    timestamps: false
});

// Indexes for better query performance
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ 'items.vendorId': 1 });
orderSchema.index({ status: 1 });
orderSchema.index({ 'paymentDetails.status': 1 });
orderSchema.index({ createdAt: -1 });

// Pre-save middleware to update timestamps
orderSchema.pre('save', function(next) {
    const now = new Date();
    this.updatedAt = new Date(now.getTime() + (5.5 * 60 * 60 * 1000)); // Add 5.5 hours for IST
    
    // Add status change to history if status changed
    if (this.isModified('status')) {
        this.statusHistory.push({
            status: this.status,
            timestamp: this.updatedAt
        });
    }
    
    next();
});

const Order = mongoose.models.Order || mongoose.model<IOrder>('Order', orderSchema);

export default Order;