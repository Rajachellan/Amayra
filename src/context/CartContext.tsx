"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Product, CartItem } from "../types";
import { toast } from "react-hot-toast";
import { shopApi, type CartPricingResponse } from "@/lib/api/shop";
import { pushEcommerceEvent } from "@/lib/gtm";

interface CartContextType {
  cart: CartItem[];
  /** Right-side cart drawer visibility */
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  setIsCartOpen: (isOpen: boolean) => void;
  toggleCart: () => void;
  addToCart: (product: Product) => void;
  addToCartWithQuantity: (
    product: Product,
    quantity: number,
    options?: { openDrawer?: boolean }
  ) => void;
  removeFromCart: (id: string) => void;
  updateQuantity: (id: string, delta: number) => void;
  clearCart: (options?: { silent?: boolean }) => void;
  buyNow: (product: Product, quantity: number) => void;
  subtotal: number;
  couponCode: string | null;
  discountAmount: number;
  applyCoupon: (code: string) => Promise<boolean>;
  removeCoupon: () => void;
  pricingResult: CartPricingResponse | null;
  loadingPricing: boolean;
  refreshPricing: () => Promise<void>;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cart, setCart] = useState<CartItem[]>([]);
  const cartRef = useRef<CartItem[]>(cart);
  cartRef.current = cart;
  const subtotal = Math.round(cart.reduce((acc, item) => acc + (Math.round(item.price) * item.quantity), 0));
  const [isCartOpen, setCartOpen] = useState(false);
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [pricingResult, setPricingResult] = useState<CartPricingResponse | null>(null);
  const [loadingPricing, setLoadingPricing] = useState<boolean>(false);

  const refreshPricing = useCallback(async () => {
    if (!cart.length) {
      setPricingResult(null);
      return;
    }
    setLoadingPricing(true);
    try {
      const items = cart.map((i) => ({ slug: i.slug, productId: i.id, quantity: i.quantity }));
      const pricing = await shopApi.calculateCart(items, couponCode || undefined);
      setPricingResult(pricing);
      if (pricing.appliedCoupon) {
        setDiscountAmount(pricing.couponDiscount);
      }
    } catch (err) {
      console.error("Cart pricing calculation error:", err);
    } finally {
      setLoadingPricing(false);
    }
  }, [cart, couponCode]);

  useEffect(() => {
    refreshPricing();
  }, [refreshPricing]);

  const applyCoupon = useCallback(
    async (code: string) => {
      const trimmed = code.trim().toUpperCase();
      if (!trimmed) return false;

      try {
        const items = cart.map((i) => ({ slug: i.slug, productId: i.id, quantity: i.quantity }));
        const pricing = await shopApi.calculateCart(items, trimmed);
        if (pricing.appliedCoupon) {
          setCouponCode(pricing.appliedCoupon.code);
          setDiscountAmount(pricing.couponDiscount);
          setPricingResult(pricing);
          toast.success(`Coupon ${pricing.appliedCoupon.code} applied!`);
          return true;
        } else {
          toast.error("Coupon is not valid for this cart");
          return false;
        }
      } catch (err: any) {
        toast.error(err?.message || "Invalid coupon code.");
        return false;
      }
    },
    [cart]
  );

  const removeCoupon = useCallback(() => {
    setCouponCode(null);
    setDiscountAmount(0);
    toast.success("Coupon removed.");
  }, []);

  useEffect(() => {
    if (!couponCode) {
      setDiscountAmount(0);
      return;
    }
    if (pricingResult?.appliedCoupon && pricingResult.appliedCoupon.code === couponCode) {
      setDiscountAmount(pricingResult.couponDiscount);
    }
  }, [subtotal, couponCode, pricingResult]);

  const setIsCartOpen = useCallback((isOpen: boolean) => setCartOpen(isOpen), []);
  const openCart = useCallback(() => setCartOpen(true), []);
  const closeCart = useCallback(() => setCartOpen(false), []);
  const toggleCart = useCallback(() => setCartOpen((o) => !o), []);

  // Load cart from local storage and sync with database stock/price on mount
  useEffect(() => {
    const savedCart = localStorage.getItem("cart");
    if (savedCart) {
      try {
        const parsedCart = JSON.parse(savedCart) as CartItem[];
        setCart(parsedCart);
        if (parsedCart.length > 0) {
          const itemsPayload = parsedCart.map((it) => ({ id: it.id, slug: it.slug }));
          shopApi
            .validateCartBatch(itemsPayload)
            .then((results) => {
              if (!Array.isArray(results)) return;
              setCart((prev) =>
                prev.map((item) => {
                  const updated = results.find((r) => r.slug === item.slug || r.id === item.id);
                  if (updated && updated.valid) {
                    const newQty = Math.min(item.quantity, updated.stock);
                    return {
                      ...item,
                      stock: updated.stock,
                      price: Math.round(updated.price),
                      quantity: Math.max(1, newQty),
                    };
                  }
                  return item;
                })
              );
            })
            .catch(() => {});
        }
      } catch (err) {
        console.error("Failed to load / sync cart:", err);
      }
    }
  }, []);

  // Save cart to local storage
  useEffect(() => {
    localStorage.setItem("cart", JSON.stringify(cart));
  }, [cart]);

  const addToCartWithQuantity = useCallback(
    (product: Product, quantity: number, options?: { openDrawer?: boolean }) => {
      const requestedQty = Math.max(1, Math.floor(quantity));
      if (
        product.isPromotionalGift ||
        product.sku === "GIFT799" ||
        product.slug === "free-gift-worth-799"
      ) {
        toast.error("This is a complimentary gift and cannot be purchased directly.");
        return;
      }

      const maxStock = typeof product.stock === "number" ? product.stock : 0;
      if (maxStock <= 0) {
        toast.error("This item is sold out.");
        return;
      }

      const currentCart = cartRef.current;
      const existingItem = currentCart.find((item) => item.id === product.id);
      const existingQty = existingItem ? existingItem.quantity : 0;
      const desiredTotal = existingQty + requestedQty;
      const isCapped = desiredTotal > maxStock;
      const targetTotal = isCapped ? Math.max(1, maxStock) : desiredTotal;
      const addedQty = Math.max(0, targetTotal - existingQty);

      if (addedQty <= 0) {
        toast.error(`Only ${maxStock} items available in stock.`);
        if (options?.openDrawer !== false) openCart();
        return;
      }

      const unitPrice = Math.round(Number(product.price) || 0);
      const sanitizedProduct = {
        ...product,
        price: unitPrice,
        oldPrice: product.oldPrice != null ? Math.round(product.oldPrice) : undefined,
      };

      setCart((prev) => {
        const prevExisting = prev.find((item) => item.id === product.id);
        const prevQty = prevExisting ? prevExisting.quantity : 0;
        const nextTotal = Math.min(maxStock, prevQty + addedQty);

        if (prevExisting) {
          return prev.map((item) =>
            item.id === product.id
              ? { ...item, ...sanitizedProduct, quantity: nextTotal, stock: maxStock }
              : item
          );
        }

        return [...prev, { ...sanitizedProduct, quantity: nextTotal, stock: maxStock }];
      });

      // Fire GA4 add_to_cart event once after product is successfully added to cart
      if (unitPrice > 0) {
        pushEcommerceEvent("add_to_cart", {
          currency: "INR",
          value: unitPrice * addedQty,
          items: [
            {
              item_id: String(product.sku || product.id),
              item_name: product.name,
              price: unitPrice,
              quantity: addedQty,
            },
          ],
        });
      }

      if (isCapped) {
        toast.error(`Only ${maxStock} in stock. Set cart quantity to ${targetTotal}.`);
      } else if (existingItem) {
        toast.success(`Updated ${product.name} in cart (${targetTotal} in cart)`);
      } else {
        toast.success(`Added ${product.name} to cart`);
      }
      if (options?.openDrawer !== false) openCart();
    },
    [openCart]
  );

  const addToCart = useCallback(
    (product: Product) => {
      addToCartWithQuantity(product, 1, { openDrawer: true });
    },
    [addToCartWithQuantity]
  );

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
    toast.error("Removed from cart");
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const maxStock = typeof item.stock === "number" ? item.stock : 0;
          const nextQty = item.quantity + delta;
          if (nextQty > maxStock) {
            toast.error(`Cannot add more. Only ${maxStock} available in stock.`);
            return { ...item, quantity: Math.max(0, maxStock), stock: maxStock };
          }
          if (nextQty < 1) return item;
          return { ...item, quantity: nextQty, stock: maxStock };
        }
        return item;
      })
    );
  };

  const clearCart = useCallback((options?: { silent?: boolean }) => {
    setCart([]);
    setCouponCode(null);
    setDiscountAmount(0);
    if (!options?.silent) toast.success("Cart cleared");
  }, []);

  const buyNow = useCallback((product: Product, quantity: number) => {
    const q = Math.max(1, Math.floor(quantity));
    setCart([{ ...product, quantity: q }]);
    toast.success(`Proceeding to checkout`);
  }, []);


  const value = useMemo(
    () => ({
      cart,
      isCartOpen,
      openCart,
      closeCart,
      setIsCartOpen,
      toggleCart,
      addToCart,
      addToCartWithQuantity,
      removeFromCart,
      updateQuantity,
      clearCart,
      buyNow,
      subtotal,
      couponCode,
      discountAmount,
      applyCoupon,
      removeCoupon,
      pricingResult,
      loadingPricing,
      refreshPricing,
    }),
    [
      cart,
      isCartOpen,
      openCart,
      closeCart,
      setIsCartOpen,
      toggleCart,
      addToCart,
      addToCartWithQuantity,
      removeFromCart,
      updateQuantity,
      clearCart,
      buyNow,
      subtotal,
      couponCode,
      discountAmount,
      applyCoupon,
      removeCoupon,
      pricingResult,
      loadingPricing,
      refreshPricing,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export function useCart(): CartContextType {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
