"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Button } from "@/components/ui/Button";
import { CheckCircle } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { pushEcommerceEvent } from "@/lib/gtm";

type ConfirmedOrderItem = {
  product?: string | { _id?: string };
  name: string;
  slug?: string;
  sku?: string;
  unitPrice: number;
  quantity: number;
  lineTotal?: number;
  isPromotionalGift?: boolean;
};

type ConfirmedOrder = {
  _id: string;
  orderNumber: string;
  status?: string;
  orderStatus?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentInfo?: {
    provider?: string;
    status?: string;
  };
  currency?: string;
  total: number;
  tax?: number;
  gstAmount?: number;
  shipping?: number;
  couponCode?: string;
  items?: ConfirmedOrderItem[];
};

const PURCHASE_TRACKED_PREFIX = "mairii_ga4_purchase_tracked_";
const BEGIN_CHECKOUT_SESSION_KEY = "mairii_ga4_begin_checkout_sig";

function hasTrackedPurchaseInStorage(transactionId: string): boolean {
  try {
    return localStorage.getItem(`${PURCHASE_TRACKED_PREFIX}${transactionId}`) === "1";
  } catch {
    return false;
  }
}

function markPurchaseTrackedInStorage(transactionId: string): void {
  try {
    localStorage.setItem(`${PURCHASE_TRACKED_PREFIX}${transactionId}`, "1");
    sessionStorage.removeItem(BEGIN_CHECKOUT_SESSION_KEY);
  } catch {
    /* ignore storage errors in private mode */
  }
}

function hasPurchaseInDataLayer(transactionId: string): boolean {
  if (typeof window === "undefined" || !Array.isArray(window.dataLayer)) return false;
  return window.dataLayer.some(
    (entry) =>
      entry &&
      entry.event === "purchase" &&
      entry.ecommerce &&
      String(entry.ecommerce.transaction_id) === transactionId
  );
}

function isOrderPaymentConfirmed(order: ConfirmedOrder): boolean {
  const orderStatus = String(order.orderStatus || "").toUpperCase();
  const legacyStatus = String(order.status || "").toLowerCase();
  const paymentStatus = String(order.paymentStatus || "").toUpperCase();
  const providerStatus = String(order.paymentInfo?.status || "").toUpperCase();
  const paymentMethod = String(order.paymentMethod || "").toUpperCase();
  const provider = String(order.paymentInfo?.provider || "").toUpperCase();

  // Never track failed, pending, or cancelled orders
  if (
    orderStatus === "CANCELLED" ||
    orderStatus === "RTO" ||
    orderStatus === "PENDING" ||
    legacyStatus === "cancelled" ||
    legacyStatus === "failed" ||
    legacyStatus === "pending_payment" ||
    paymentStatus === "FAILED" ||
    paymentStatus === "PENDING" ||
    paymentStatus === "COD_PENDING"
  ) {
    return false;
  }

  // Must be confirmed as paid/captured
  const paid =
    paymentStatus === "CAPTURED" ||
    providerStatus === "CAPTURED" ||
    legacyStatus === "paid" ||
    legacyStatus === "processing" ||
    legacyStatus === "shipped" ||
    legacyStatus === "delivered";

  if (!paid) return false;

  // Track both Razorpay (PREPAID/ONLINE) and Store Credit successful orders
  const supportedMethod =
    paymentMethod === "PREPAID" ||
    paymentMethod === "ONLINE" ||
    paymentMethod === "STORE_CREDIT" ||
    provider === "RAZORPAY" ||
    provider === "STORE_CREDIT";

  return supportedMethod;
}

function SuccessContent() {
  const params = useSearchParams();
  const orderNumber = (params.get("order") ?? "").trim();
  const { user, loading: authLoading } = useAuth();
  const trackedTxRef = useRef<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrder | null>(null);

  useEffect(() => {
    if (!orderNumber || authLoading || !user) return;
    if (trackedTxRef.current === orderNumber) return;

    let cancelled = false;

    const fetchAndTrack = async () => {
      try {
        const orderData = await api<ConfirmedOrder>(
          `/orders/${encodeURIComponent(orderNumber)}`
        );
        if (cancelled || !orderData) return;

        setConfirmedOrder(orderData);

        if (!isOrderPaymentConfirmed(orderData)) {
          return;
        }

        const transactionId = String(orderData.orderNumber || orderData._id).trim();
        if (!transactionId) return;

        // Strictly fire purchase only once per transaction (across re-renders, refreshes & revisits)
        if (
          trackedTxRef.current === transactionId ||
          hasTrackedPurchaseInStorage(transactionId) ||
          hasPurchaseInDataLayer(transactionId)
        ) {
          trackedTxRef.current = transactionId;
          return;
        }

        const rawItems = Array.isArray(orderData.items) ? orderData.items : [];
        const paidItems = rawItems.filter(
          (item) => !item.isPromotionalGift && Number(item.unitPrice) > 0
        );
        const itemsToSend = (paidItems.length > 0 ? paidItems : rawItems).map((item) => {
          const productRef =
            typeof item.product === "object" && item.product !== null
              ? item.product._id
              : item.product;
          return {
            item_id: String(item.sku || productRef || item.slug || ""),
            item_name: String(item.name || ""),
            price: Number(item.unitPrice) || 0,
            quantity: Number(item.quantity) || 1,
          };
        });

        const taxAmount =
          typeof orderData.tax === "number" && Number.isFinite(orderData.tax)
            ? Number(orderData.tax)
            : typeof orderData.gstAmount === "number" && Number.isFinite(orderData.gstAmount)
              ? Number(orderData.gstAmount)
              : undefined;

        const ecommercePayload: Record<string, unknown> = {
          transaction_id: transactionId,
          currency: orderData.currency || "INR",
          value: Number(orderData.total) || 0,
          items: itemsToSend,
        };

        if (taxAmount !== undefined) {
          ecommercePayload.tax = taxAmount;
        }
        if (typeof orderData.shipping === "number" && Number.isFinite(orderData.shipping)) {
          ecommercePayload.shipping = Number(orderData.shipping);
        }
        if (orderData.couponCode) {
          ecommercePayload.coupon = String(orderData.couponCode);
        }

        // Mark tracked before pushing to prevent concurrent duplicates
        trackedTxRef.current = transactionId;
        markPurchaseTrackedInStorage(transactionId);

        pushEcommerceEvent("purchase", ecommercePayload);
      } catch {
        /* Order not found, unpaid, or network error — do not fire purchase */
      }
    };

    void fetchAndTrack();

    return () => {
      cancelled = true;
    };
  }, [orderNumber, authLoading, user]);

  const displayOrderNumber = confirmedOrder?.orderNumber || orderNumber;

  return (
    <div className="w-full max-w-lg mx-auto text-center px-6 py-16">
      <CheckCircle className="w-16 h-16 text-green-600 mx-auto mb-6" />
      <h1 className="text-3xl font-serif text-brand-emerald tracking-widest uppercase mb-4">
        Thank you
      </h1>
      <p className="text-gray-600 mb-8 leading-relaxed">
        Your payment was received{displayOrderNumber ? ` for order ${displayOrderNumber}` : ""}. You
        can review this order anytime from your profile.
      </p>
      <div className="flex flex-col sm:flex-row gap-4 justify-center">
        <Link href="/profile">
          <Button variant="gold">View orders</Button>
        </Link>
        <Link href="/category/all">
          <Button variant="outline">Continue shopping</Button>
        </Link>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <main className="min-h-screen bg-[#FAF8F5] flex flex-col">
      <Navbar />
      <div className="flex-1 flex items-center justify-center pt-28 pb-16">
        <Suspense
          fallback={
            <p className="text-center text-gray-500">Loading…</p>
          }
        >
          <SuccessContent />
        </Suspense>
      </div>
      <Footer />
    </main>
  );
}
