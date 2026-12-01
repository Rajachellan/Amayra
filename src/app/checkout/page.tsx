"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { api } from "@/lib/api";
import { ArrowLeft, Loader2, CreditCard, Trash2, CheckCircle2, AlertCircle, Sparkles, Tag, Plus } from "lucide-react";
import toast from "react-hot-toast";
import { addressFormSchema } from "@/lib/validation/customerProfile";
import { formatPrice } from "@/lib/formatPrice";
import { pushEcommerceEvent } from "@/lib/gtm";
type RazorpaySuccess = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayConstructor = new (options: Record<string, unknown>) => { open: () => void };

type CheckoutBody = {
  orderId: string;
  orderNumber: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
  key: string;
  paymentMethod?: string;
  payableAmount?: number;
  storeCreditAmount?: number;
  displayTotal?: number;
};

type AppliedStoreCredit = {
  code: string;
  availableBalance: number;
  initialBalance: number;
  expiryDate: string;
  creditNoteNumber?: string;
};

type CustomerAddress = {
  id?: string;
  label?: string;
  fullName?: string;
  phone?: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  isDefault?: boolean;
};

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(false);
    if (window.Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

const CHECKOUT_SHIPPING_PREFIX = "Mairii_checkout_shipping_v1_";
const BEGIN_CHECKOUT_SESSION_KEY = "mairii_ga4_begin_checkout_sig";

/** Razorpay Standard Checkout accent (nearest solid hex to storefront `gold-gradient` CTA). */
const RAZORPAY_CHECKOUT_THEME = {
  color: "#c49a29",
  backdrop_color: "#111827",
} as const;

function shippingStorageKey(customerId: string) {
  return `${CHECKOUT_SHIPPING_PREFIX}${customerId}`;
}

type ShippingDraft = {
  fullName: string;
  phone: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
};

function readShippingDraft(customerId: string): Partial<ShippingDraft> | null {
  try {
    const raw = sessionStorage.getItem(shippingStorageKey(customerId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<ShippingDraft>;
    return d && typeof d === "object" ? d : null;
  } catch {
    return null;
  }
}

function writeShippingDraft(customerId: string, draft: ShippingDraft) {
  try {
    sessionStorage.setItem(shippingStorageKey(customerId), JSON.stringify(draft));
  } catch {
    /* quota / private mode */
  }
}

export function clearCheckoutShippingDraft(customerId: string) {
  try {
    sessionStorage.removeItem(shippingStorageKey(customerId));
  } catch {
    /* ignore */
  }
}

export default function CheckoutPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { cart, subtotal, clearCart, openCart, couponCode, discountAmount, pricingResult, loadingPricing } = useCart();
  const hasTrackedBeginCheckoutRef = useRef(false);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [stateVal, setStateVal] = useState("");
  const [pincode, setPincode] = useState("");
  const [country, setCountry] = useState("IN");
  const [addressLabel, setAddressLabel] = useState("Home");
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [saveAddressToProfile, setSaveAddressToProfile] = useState(true);
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddress[]>([]);
  const [savingNewAddress, setSavingNewAddress] = useState(false);

  const [paying, setPaying] = useState(false);
  const [creditInputCode, setCreditInputCode] = useState("");
  const [validatingCredit, setValidatingCredit] = useState(false);
  const [appliedCredits, setAppliedCredits] = useState<AppliedStoreCredit[]>([]);
  const [availableCustomerCredits, setAvailableCustomerCredits] = useState<any[]>([]);

  const FREE_SHIPPING_THRESHOLD = pricingResult?.freeShippingThreshold ?? 999;
  const DISCOUNT_THRESHOLD = pricingResult?.discountSlab?.minimumCartValue ?? 3499;
  const GIFT_THRESHOLD = pricingResult?.freeGift?.threshold ?? 6999;

  const shipping =
    pricingResult?.shipping ??
    (subtotal > 0 && subtotal < FREE_SHIPPING_THRESHOLD ? (pricingResult?.shippingFee ?? 199) : 0);
  const automaticDiscount = pricingResult
    ? Math.round(pricingResult.automaticDiscount)
    : subtotal >= DISCOUNT_THRESHOLD
      ? Math.round(subtotal * 0.1)
      : 0;
  const discountSlabPercentage = pricingResult?.discountSlab?.discountPercentage ?? (subtotal >= DISCOUNT_THRESHOLD ? 10 : 0);
  const appliedCouponDiscount = pricingResult ? Math.round(pricingResult.couponDiscount) : Math.round(discountAmount);

  const displayTotal = Math.round(
    pricingResult
      ? pricingResult.finalAmount + shipping
      : Math.max(0, subtotal - discountAmount - automaticDiscount + shipping)
  );

  let runningOrderBalance = displayTotal;
  const creditAllocations = appliedCredits.map((c) => {
    const applied = Math.min(c.availableBalance, runningOrderBalance);
    const remaining = c.availableBalance - applied;
    runningOrderBalance = Math.max(0, runningOrderBalance - applied);
    return {
      ...c,
      appliedAmount: applied,
      remainingAfterOrder: remaining,
    };
  });

  const totalStoreCreditApplied = creditAllocations.reduce((sum, c) => sum + c.appliedAmount, 0);
  const finalPayable = Math.max(0, displayTotal - totalStoreCreditApplied);

  async function handleApplyCreditCode(codeToApply?: string) {
    const raw = (codeToApply || creditInputCode).trim().toUpperCase();
    if (!raw) {
      toast.error("Please enter a store credit code");
      return;
    }
    if (appliedCredits.some((c) => c.code.toUpperCase() === raw)) {
      toast.error("This store credit code is already applied");
      return;
    }
    setValidatingCredit(true);
    try {
      const res = await api<{
        valid: boolean;
        couponCode: string;
        availableBalance: number;
        initialBalance: number;
        expiryDate: string;
        creditNoteNumber?: string;
      }>("/store-credits/validate", {
        method: "POST",
        body: JSON.stringify({ code: raw }),
      });

      if (!res.valid) {
        toast.error("Invalid store credit");
        return;
      }

      setAppliedCredits((prev) => [
        ...prev,
        {
          code: res.couponCode,
          availableBalance: res.availableBalance,
          initialBalance: res.initialBalance,
          expiryDate: res.expiryDate,
          creditNoteNumber: res.creditNoteNumber,
        },
      ]);
      setCreditInputCode("");
      toast.success(`Store credit ₹${formatPrice(res.availableBalance)} applied!`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to apply store credit");
    } finally {
      setValidatingCredit(false);
    }
  }

  function handleRemoveCredit(code: string) {
    setAppliedCredits((prev) => prev.filter((c) => c.code !== code));
    toast("Store credit removed", { icon: "ℹ️" });
  }

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth/login?next=/checkout");
      return;
    }
    api<{ name?: string; phone?: string; addresses?: CustomerAddress[] }>("/auth/customer/me")
      .then((me) => {
        setFullName(me.name ?? "");
        setPhone(me.phone ?? "");
        const list = me.addresses ?? [];
        setSavedAddresses(list);
        const a = list.find((x) => x.isDefault) ?? list[0];
        if (a) {
          if (a.id) setSelectedAddressId(a.id);
          if (a.label) setAddressLabel(a.label);
          if (a.fullName) setFullName(a.fullName);
          else if (me.name) setFullName(me.name);
          if (a.phone) setPhone(a.phone);
          else if (me.phone) setPhone(me.phone);
          if (a.line1) setLine1(a.line1);
          if (a.city) setCity(a.city);
          if (a.state) setStateVal(a.state);
          if (a.pincode) setPincode(a.pincode);
          if (a.country) setCountry(a.country);
        }
      })
      .catch(() => {
        /* me already implied by checkout gate */
      })
      .finally(() => {
        setProfileLoaded(true);
        api<{ credits?: any[] }>("/store-credits/me")
          .then((res) => {
            const active = (res.credits || []).filter(
              (c) => (c.status === "ACTIVE" || c.status === "PARTIALLY_REDEEMED") && c.availableBalance > 0
            );
            setAvailableCustomerCredits(active);
          })
          .catch(() => {});
      });
  }, [authLoading, user, router]);

  /** Restore typed shipping before persistence effects run (avoid wiping session draft). */
  useLayoutEffect(() => {
    if (!user?.id || !profileLoaded) return;
    const draft = readShippingDraft(user.id);
    if (!draft) return;
    if (draft.fullName) setFullName(draft.fullName);
    if (draft.phone) setPhone(draft.phone);
    if (draft.line1) setLine1(draft.line1);
    if (draft.city) setCity(draft.city);
    if (draft.state) setStateVal(draft.state);
    if (draft.pincode) setPincode(draft.pincode);
    if (draft.country) setCountry(draft.country);
  }, [user?.id, profileLoaded]);

  /** Persist shipping while editing. */
  useEffect(() => {
    if (!user?.id || !profileLoaded) return;
    writeShippingDraft(user.id, {
      fullName,
      phone,
      line1,
      city,
      state: stateVal,
      pincode,
      country,
    });
  }, [user?.id, profileLoaded, fullName, phone, line1, city, stateVal, pincode, country]);

  const freeGiftEnabled = Boolean(pricingResult?.freeGift?.enabled);
  const freeGiftUnlocked = Boolean(pricingResult?.freeGift?.unlocked);
  const freeGiftName = pricingResult?.freeGift?.name || "Free Gift (Worth ₹799)";

  const validCart = useMemo(() => {
    const list = [...cart.filter((i) => i.slug?.trim())];
    if (freeGiftEnabled && freeGiftUnlocked) {
      list.push({
        id: "free-gift-id",
        name: freeGiftName,
        slug: "free-gift-worth-799",
        price: 0,
        quantity: 1,
        category: "Gift",
        image: "/images/gift-box.webp",
      } as any);
    }
    return list;
  }, [cart, freeGiftEnabled, freeGiftUnlocked, freeGiftName]);

  /** Fire GA4 begin_checkout strictly once per checkout entry/session when valid paid items are loaded. */
  useEffect(() => {
    if (hasTrackedBeginCheckoutRef.current) return;
    if (authLoading || !user || !profileLoaded || loadingPricing) return;

    const paidItems = validCart.filter(
      (item) =>
        Number(item.price) > 0 &&
        item.id !== "free-gift-id" &&
        !(item as { isPromotionalGift?: boolean }).isPromotionalGift
    );
    if (paidItems.length === 0) return;

    const complimentaryGiftValue = validCart
      .filter(
        (item) =>
          item.id === "free-gift-id" ||
          Boolean((item as { isPromotionalGift?: boolean }).isPromotionalGift)
      )
      .reduce(
        (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1),
        0
      );

    const checkoutValue = Math.max(0, Math.round(displayTotal - complimentaryGiftValue));
    const cartSig = `${user.id}:${paidItems
      .map((item) => `${item.id}:${item.quantity}:${item.price}`)
      .sort()
      .join("|")}:${checkoutValue}`;

    // Guard against duplicate fires across remounts, StrictMode, refreshes, or already-pushed dataLayer events
    try {
      if (sessionStorage.getItem(BEGIN_CHECKOUT_SESSION_KEY) === cartSig) {
        hasTrackedBeginCheckoutRef.current = true;
        return;
      }
    } catch {
      /* ignore private mode */
    }

    if (
      typeof window !== "undefined" &&
      Array.isArray(window.dataLayer) &&
      window.dataLayer.some((entry) => entry && entry.event === "begin_checkout")
    ) {
      hasTrackedBeginCheckoutRef.current = true;
      return;
    }

    hasTrackedBeginCheckoutRef.current = true;
    try {
      sessionStorage.setItem(BEGIN_CHECKOUT_SESSION_KEY, cartSig);
    } catch {
      /* ignore private mode */
    }

    pushEcommerceEvent("begin_checkout", {
      currency: "INR",
      value: checkoutValue,
      items: paidItems.map((item) => ({
        item_id: String(item.id),
        item_name: item.name,
        price: Number(item.price),
        quantity: Number(item.quantity),
      })),
    });
  }, [authLoading, user, profileLoaded, loadingPricing, validCart, displayTotal]);

  function applySavedAddress(a: CustomerAddress) {
    if (a.id) setSelectedAddressId(a.id);
    if (a.label) setAddressLabel(a.label);
    if (a.fullName) setFullName(a.fullName);
    if (a.phone) setPhone(a.phone);
    if (a.line1) setLine1(a.line1);
    if (a.city) setCity(a.city);
    if (a.state) setStateVal(a.state);
    if (a.pincode) setPincode(a.pincode);
    if (a.country) setCountry(a.country);
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!user || validCart.length === 0) {
      toast.error("Your cart is empty or invalid for checkout.");
      return;
    }
    const validated = addressFormSchema.safeParse({
      label: addressLabel.trim() || "Home",
      fullName,
      phone,
      line1,
      line2: "",
      city,
      state: stateVal,
      pincode,
      country: country || "IN",
      isDefault: false,
    });
    if (!validated.success) {
      const msg = validated.error.issues[0]?.message ?? "Check your shipping details";
      toast.error(msg);
      return;
    }

    setPaying(true);
    try {
      const missingSlug = cart.some((i) => !i.slug?.trim());
      if (missingSlug) throw new Error("Some items are missing a product reference. Empty your cart and re-add from the catalogue.");

      const ship = validated.data;
      const browserGaClientId = (() => {
        if (typeof document === "undefined") return undefined;
        const match = document.cookie.match(/(?:^|;\s*)_ga=([^;]+)/);
        if (!match) return undefined;
        const parts = match[1].split(".");
        if (parts.length >= 4 && parts[0].startsWith("GA")) {
          return `${parts[2]}.${parts[3]}`;
        }
        return match[1];
      })();

      const checkoutRes = await api<CheckoutBody>("/orders/checkout", {
        method: "POST",
        body: JSON.stringify({
          items: validCart.map((c) => ({ slug: c.slug!.trim(), quantity: c.quantity })),
          shippingAddress: {
            fullName: ship.fullName,
            phone: ship.phone,
            line1: ship.line1,
            city: ship.city,
            state: ship.state,
            pincode: ship.pincode,
            country: ship.country || "IN",
          },
          couponCode: couponCode || undefined,
          storeCreditCodes: appliedCredits.length > 0 ? appliedCredits.map((c) => c.code) : undefined,
          gaClientId: browserGaClientId,
        }),
      });

      // Zero-payment Order directly settled with Store Credit
      if (checkoutRes.paymentMethod === "STORE_CREDIT" || checkoutRes.amount === 0) {
        if (saveAddressToProfile) {
          try {
            await api("/auth/customer/me/addresses", {
              method: "POST",
              body: JSON.stringify({
                ...ship,
                label: addressLabel.trim() || "Home",
                isDefault: savedAddresses.length === 0,
              }),
            });
          } catch {
            /* non-blocking */
          }
        }
        clearCart();
        clearCheckoutShippingDraft(user.id);
        try {
          sessionStorage.removeItem(BEGIN_CHECKOUT_SESSION_KEY);
        } catch {
          /* ignore */
        }
        toast.success("Order confirmed successfully with Store Credit!");
        router.push(`/checkout/success?order=${encodeURIComponent(checkoutRes.orderNumber)}`);
        return;
      }

      const key = checkoutRes.key || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      if (!key) throw new Error("Payment key not configured (set RAZORPAY_KEY_ID on server or NEXT_PUBLIC_RAZORPAY_KEY_ID)");

      const rzOk = await loadRazorpay();
      const RZ = typeof window !== "undefined" ? window.Razorpay : undefined;
      if (!rzOk || !RZ) throw new Error("Could not load Razorpay checkout");

      await new Promise<void>((resolve) => {
        const rzp = new RZ({
          key,
          amount: checkoutRes.amount,
          currency: checkoutRes.currency ?? "INR",
          order_id: checkoutRes.razorpayOrderId,
          name: "MaiRii",
          description: `Order ${checkoutRes.orderNumber}`,
          prefill: {
            email: user.email,
            name: fullName.trim(),
            contact: phone.trim(),
          },
          theme: RAZORPAY_CHECKOUT_THEME,
          handler(response: RazorpaySuccess) {
            void (async () => {
              try {
                await api("/payments/verify", {
                  method: "POST",
                  body: JSON.stringify({
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature,
                    gaClientId: browserGaClientId,
                  }),
                });
                if (saveAddressToProfile) {
                  try {
                    await api("/auth/customer/me/addresses", {
                      method: "POST",
                      body: JSON.stringify({
                        ...ship,
                        label: addressLabel.trim() || "Home",
                        isDefault: savedAddresses.length === 0,
                      }),
                    });
                  } catch {
                    /* non-blocking — order already paid */
                  }
                }
                clearCart();
                clearCheckoutShippingDraft(user.id);
                try {
                  sessionStorage.removeItem(BEGIN_CHECKOUT_SESSION_KEY);
                } catch {
                  /* ignore */
                }
                toast.success("Payment successful");
                router.push(`/checkout/success?order=${encodeURIComponent(checkoutRes.orderNumber)}`);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Payment verification failed");
                router.push("/checkout/failed");
              } finally {
                resolve();
              }
            })();
          },
          modal: {
            ondismiss() {
              setPaying(false);
              toast("Payment cancelled", { icon: "ℹ️" });
              resolve();
            },
          },
        });
        rzp.open();
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Checkout failed");
      router.push("/checkout/failed");
    } finally {
      setPaying(false);
    }
  }

  if (authLoading || !user || !profileLoaded) {
    return (
      <main className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <div className="flex-grow flex items-center justify-center pt-32">
          <Loader2 className="w-10 h-10 animate-spin text-brand-emerald" />
        </div>
        <Footer />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50">
      <Navbar />

      <section className="pt-40 pb-24">
        <div className="container mx-auto px-6">
          <button
            type="button"
            onClick={() => openCart()}
            className="inline-flex items-center mb-8 border-0 bg-transparent p-0 text-[10px] uppercase tracking-[0.2em] text-gray-500 hover:text-brand-gold cursor-pointer"
          >
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to cart
          </button>

          <h1 className="text-4xl md:text-5xl font-serif text-brand-emerald mb-12 tracking-widest uppercase">
            Checkout
          </h1>

          <div className="flex flex-col lg:flex-row gap-12">
            <form className="w-full lg:w-2/3 space-y-6 bg-white p-8 shadow-sm" onSubmit={handlePay}>
              <h2 className="font-serif text-xl tracking-widest uppercase pb-4 border-b">Shipping</h2>

              {savedAddresses.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                      Use a saved address
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAddressId(null);
                        setAddressLabel("Home");
                        setLine1("");
                        setCity("");
                        setStateVal("");
                        setPincode("");
                      }}
                      className="text-xs font-semibold text-brand-emerald hover:underline cursor-pointer"
                    >
                      + Add New Address
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {savedAddresses.map((a, i) => {
                      const isSelected = selectedAddressId === a.id;
                      const rawLabel = a.label && String(a.label).trim();
                      const labelText = rawLabel || `Address ${i + 1}`;
                      const tagIcon = labelText.toLowerCase().includes("home")
                        ? "🏠"
                        : labelText.toLowerCase().includes("work") || labelText.toLowerCase().includes("office")
                          ? "💼"
                          : "📍";
                      return (
                        <button
                          key={a.id ?? `${a.line1}-${i}`}
                          type="button"
                          onClick={() => applySavedAddress(a)}
                          className={`px-3 py-2 rounded-lg border text-xs tracking-wider transition flex items-center gap-1.5 cursor-pointer ${
                            isSelected
                              ? "border-brand-emerald bg-brand-emerald text-white font-bold shadow-sm"
                              : "border-stone-200 bg-stone-50 text-stone-700 hover:border-[#c9a84c] hover:bg-white"
                          }`}
                        >
                          <span>{tagIcon}</span>
                          <span className="font-semibold uppercase">{labelText}</span>
                          {a.isDefault ? <span className="opacity-75 font-normal text-[10px]">· DEFAULT</span> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                    Address Label / Type
                  </label>
                  <div className="flex flex-wrap gap-2 pt-1 pb-1">
                    {["Home", "Work", "Office", "Parents", "Other"].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setAddressLabel(tag)}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold uppercase tracking-wider transition border ${
                          addressLabel === tag
                            ? "bg-brand-emerald text-white border-brand-emerald"
                            : "bg-stone-50 text-stone-600 border-stone-200 hover:border-brand-gold"
                        }`}
                      >
                        {tag === "Home" ? "🏠 Home" : tag === "Work" || tag === "Office" ? "💼 " + tag : "📍 " + tag}
                      </button>
                    ))}
                  </div>
                  <input
                    required
                    value={addressLabel}
                    onChange={(e) => setAddressLabel(e.target.value)}
                    placeholder="e.g. Home, Work, Office, Parents"
                    className="w-full border border-gray-200 px-4 py-2 text-sm focus:outline-none focus:border-brand-gold"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Full name</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full border border-gray-200 px-4 py-3 text-sm focus:outline-none focus:border-brand-gold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Phone</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full border border-gray-200 px-4 py-3 text-sm focus:outline-none focus:border-brand-gold"
                  />
                </div>
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Address line</label>
                  <input
                    required
                    value={line1}
                    onChange={(e) => setLine1(e.target.value)}
                    className="w-full border border-gray-200 px-4 py-3 text-sm focus:outline-none focus:border-brand-gold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">City</label>
                  <input required value={city} onChange={(e) => setCity(e.target.value)} className="w-full border border-gray-200 px-4 py-3 text-sm focus:outline-none focus:border-brand-gold" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">State</label>
                  <input required value={stateVal} onChange={(e) => setStateVal(e.target.value)} className="w-full border border-gray-200 px-4 py-3 text-sm focus:outline-none focus:border-brand-gold" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Pincode</label>
                  <input required value={pincode} onChange={(e) => setPincode(e.target.value)} className="w-full border border-gray-200 px-4 py-3 text-sm focus:outline-none focus:border-brand-gold" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Country</label>
                  <input required value={country} onChange={(e) => setCountry(e.target.value)} className="w-full border border-gray-200 px-4 py-3 text-sm focus:outline-none focus:border-brand-gold" />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveAddressToProfile}
                  onChange={(e) => setSaveAddressToProfile(e.target.checked)}
                  className="rounded border-stone-300 text-[#c9a84c] focus:ring-[#c9a84c]"
                />
                Save this address to my account for next time
              </label>

              {selectedAddressId === null && (
                <button
                  type="button"
                  disabled={savingNewAddress}
                  onClick={async () => {
                    const validated = addressFormSchema.safeParse({
                      label: addressLabel.trim() || "Home",
                      fullName,
                      phone,
                      line1,
                      line2: "",
                      city,
                      state: stateVal,
                      pincode,
                      country: country || "IN",
                      isDefault: savedAddresses.length === 0,
                    });
                    if (!validated.success) {
                      const msg = validated.error.issues[0]?.message ?? "Check your shipping details";
                      toast.error(msg);
                      return;
                    }
                    setSavingNewAddress(true);
                    try {
                      const updated = await api<{ name?: string; phone?: string; addresses?: CustomerAddress[] }>("/auth/customer/me/addresses", {
                        method: "POST",
                        body: JSON.stringify(validated.data),
                      });
                      const list = updated.addresses ?? [];
                      setSavedAddresses(list);
                      const newAddr = list.find((a) => a.line1 === line1 && a.pincode === pincode) ?? list[list.length - 1];
                      if (newAddr && newAddr.id) {
                        setSelectedAddressId(newAddr.id);
                      }
                      toast.success("Address saved to profile!");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Failed to save address");
                    } finally {
                      setSavingNewAddress(false);
                    }
                  }}
                  className="w-full mt-2 border border-brand-emerald text-brand-emerald hover:bg-brand-emerald hover:text-white transition font-bold py-2.5 rounded text-xs uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2"
                >
                  {savingNewAddress ? (
                    <>
                      <Loader2 className="animate-spin w-4 h-4" /> Saving…
                    </>
                  ) : (
                    "Save Address to Profile"
                  )}
                </button>
              )}

              {/* STORE CREDIT / CREDIT NOTE SECTION */}
              <div className="pt-6 border-t border-stone-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-[#c9a84c]/20 text-[#c9a84c]">
                      <CreditCard className="w-4 h-4" />
                    </span>
                    <h3 className="font-serif text-base tracking-wider uppercase text-stone-900 font-semibold">
                      Apply Store Credit / Credit Note
                    </h3>
                  </div>
                  {totalStoreCreditApplied > 0 && (
                    <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                      -₹{formatPrice(totalStoreCreditApplied)} Applied
                    </span>
                  )}
                </div>

                <p className="text-xs text-stone-500">
                  Have a credit note coupon code from a return? Enter your code below. Validity is 3 months (90 days) from issue date.
                </p>

                {/* Available credits in account */}
                {availableCustomerCredits.length > 0 && (
                  <div className="space-y-1.5 p-3.5 bg-stone-50 rounded-xl border border-stone-200">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">
                      Available In Your Account:
                    </span>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {availableCustomerCredits.map((ac) => {
                        const isAlreadyApplied = appliedCredits.some((x) => x.code === ac.couponCode);
                        return (
                          <button
                            key={ac._id}
                            type="button"
                            disabled={isAlreadyApplied}
                            onClick={() => handleApplyCreditCode(ac.couponCode)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                              isAlreadyApplied
                                ? "bg-stone-200 text-stone-400 border-stone-200 cursor-not-allowed"
                                : "bg-white text-stone-800 border-stone-300 hover:border-[#c9a84c] hover:text-[#0B2516] shadow-2xs"
                            }`}
                          >
                            <span className="font-mono font-bold">{ac.couponCode}</span>
                            <span className="text-stone-500">(₹{formatPrice(ac.availableBalance)})</span>
                            {isAlreadyApplied ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 ml-0.5" />
                            ) : (
                              <Plus className="w-3.5 h-3.5 text-[#c9a84c] ml-0.5" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Manual Code Input */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={creditInputCode}
                    onChange={(e) => setCreditInputCode(e.target.value.toUpperCase())}
                    placeholder="Enter Coupon Code (e.g. SC-A8F2-E93C)"
                    className="flex-1 font-mono uppercase text-xs tracking-wider border border-gray-200 px-4 py-3 rounded focus:outline-none focus:border-[#c9a84c]"
                  />
                  <button
                    type="button"
                    disabled={validatingCredit || !creditInputCode.trim()}
                    onClick={() => handleApplyCreditCode()}
                    className="px-6 py-3 bg-[#0B2516] text-white text-xs uppercase tracking-widest font-bold rounded hover:bg-[#103822] disabled:opacity-50 transition flex items-center gap-2 cursor-pointer"
                  >
                    {validatingCredit ? <Loader2 className="w-4 h-4 animate-spin" /> : "Apply"}
                  </button>
                </div>

                {/* Applied Credits List */}
                {creditAllocations.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    {creditAllocations.map((c) => (
                      <div
                        key={c.code}
                        className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-center justify-between text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#0B2516] text-sm">{c.code}</span>
                            {c.creditNoteNumber && (
                              <span className="text-[10px] text-stone-500 font-mono">({c.creditNoteNumber})</span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-stone-600">
                            <span>Available: <strong>₹{formatPrice(c.availableBalance)}</strong></span>
                            <span>Applied: <strong className="text-emerald-700">₹{formatPrice(c.appliedAmount)}</strong></span>
                            <span>Remaining: <strong>₹{formatPrice(c.remainingAfterOrder)}</strong></span>
                          </div>
                          <p className="text-[10px] text-stone-400">
                            Valid until {new Date(c.expiryDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCredit(c.code)}
                          className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Remove store credit"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <Button type="submit" variant="gold" size="lg" className="w-full mt-4" disabled={validCart.length === 0 || paying}>
                {paying ? (
                  <>
                    <Loader2 className="animate-spin mr-2 w-5 h-5" /> Processing…
                  </>
                ) : finalPayable === 0 && totalStoreCreditApplied > 0 ? (
                  "Place Order with Store Credit (₹0)"
                ) : totalStoreCreditApplied > 0 ? (
                  `Pay ₹${formatPrice(finalPayable)} securely`
                ) : (
                  "Pay securely"
                )}
              </Button>
              <p className="text-[10px] text-gray-400 text-center uppercase tracking-widest">
                Total charged is validated on our server ({formatPrice(displayTotal)} INR is an estimate; final amount follows live prices).
              </p>
            </form>

            <aside className="w-full lg:w-1/3">
              <div className="bg-white p-8 shadow-sm space-y-6 sticky top-32">
                <div className="flex items-center justify-between pb-4 border-b">
                  <h3 className="font-serif text-xl tracking-widest uppercase">Your order</h3>
                  <span className="text-xs font-sans font-bold text-gray-500 uppercase tracking-wider">
                    {validCart.reduce((acc, i) => acc + i.quantity, 0)} Items
                  </span>
                </div>
                {validCart.length === 0 ? (
                  <p className="text-sm text-gray-500">Your cart is empty.</p>
                ) : (
                  <ul className="space-y-4 max-h-80 overflow-y-auto pr-1">
                    {validCart.map((item) => {
                      const isGift = item.id === "free-gift-id" || item.price === 0;
                      return (
                        <li key={item.id} className="flex gap-4 items-center">
                          <div className="relative w-16 h-20 shrink-0 overflow-hidden rounded bg-gray-50 border border-stone-100">
                            <Image
                              src={item.image}
                              alt={item.name}
                              fill
                              sizes="64px"
                              quality={70}
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-serif text-brand-emerald truncate font-medium">{item.name}</p>
                            {isGift ? (
                              <span className="inline-block bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wider uppercase mt-0.5">
                                🎁 COMPLIMENTARY GIFT
                              </span>
                            ) : (
                              <p className="text-[11px] text-gray-500 tracking-wide mt-0.5">
                                QTY {item.quantity} × ₹{formatPrice(item.price)}
                              </p>
                            )}
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold text-brand-emerald">
                              {isGift ? "FREE" : `₹${formatPrice(item.price * item.quantity)}`}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="border-t pt-4 space-y-2.5 text-xs uppercase tracking-widest">
                  <div className="flex justify-between text-gray-600">
                    <span>Items Subtotal</span>
                    <span className="font-semibold text-gray-900">₹{formatPrice(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Delivery / Shipping</span>
                    {shipping > 0 ? (
                      <span className="font-semibold text-gray-900">₹{formatPrice(shipping)}</span>
                    ) : (
                      <span className="font-bold text-emerald-700">FREE</span>
                    )}
                  </div>
                  {automaticDiscount > 0 && (
                    <div className="flex justify-between text-[#c4a064] font-semibold">
                      <span>Slab Discount ({discountSlabPercentage}% Off)</span>
                      <span>- ₹{formatPrice(automaticDiscount)}</span>
                    </div>
                  )}
                  {appliedCouponDiscount > 0 && (
                    <div className="flex justify-between text-[#c4a064] font-semibold">
                      <span>Discount ({couponCode})</span>
                      <span>- ₹{formatPrice(appliedCouponDiscount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-gray-400 text-[10px]">
                    <span>Taxes & Duties</span>
                    <span>Included</span>
                  </div>
                  {totalStoreCreditApplied > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Store Credit Applied</span>
                      <span>- ₹{formatPrice(totalStoreCreditApplied)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-serif font-bold text-brand-emerald text-base pt-3 border-t">
                    <span className="uppercase tracking-widest text-xs">
                      {totalStoreCreditApplied > 0 ? "Final Payable" : "Estimated total"}
                    </span>
                    <span className={finalPayable === 0 && totalStoreCreditApplied > 0 ? "text-emerald-700 font-bold" : ""}>
                      ₹{formatPrice(finalPayable)}
                    </span>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <Footer />
    </main>
  );
}
