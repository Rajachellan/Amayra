"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { Heart, Eye, ShoppingBag } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { useWishlist } from "@/context/WishlistContext";
import { formatPrice } from "@/lib/formatPrice";
import { resolveOptionalMediaUrl } from "@/lib/apiBase";
import { usePrefetchProductDetail } from "@/hooks/useProductDetail";
import { Product } from "@/types";

interface ProductCardProps {
  product: Product;
  priority?: boolean;
}

export const ProductCard = React.memo(({ product, priority = false }: ProductCardProps) => {
  const { addToCart } = useCart();
  const { toggleWishlist, isInWishlist } = useWishlist();
  const prefetchProduct = usePrefetchProductDetail();

  const resolvedSrc = typeof product.image === "string"
    ? resolveOptionalMediaUrl(product.image)
    : (product.image as any) || null;

  const [hasImgError, setHasImgError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    setHasImgError(false);
    setIsLoaded(false);
  }, [product.image]);

  const finalSrc = !hasImgError && resolvedSrc ? resolvedSrc : "/images/placeholder.svg";

  const isFavorite = isInWishlist(product.id);
  const productHref = `/product/${product.slug ?? product.id}`;
  const isSoldOut = typeof product.stock === "number" && product.stock <= 0;

  const handleMouseEnter = () => {
    if (product.slug) {
      prefetchProduct(product.slug);
    }
  };

  return (
    <motion.div
      initial={priority ? false : { opacity: 0, y: 12 }}
      whileInView={priority ? undefined : { opacity: 1, y: 0 }}
      viewport={priority ? undefined : { once: true, margin: "180px" }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      onMouseEnter={handleMouseEnter}
      className="group relative bg-white overflow-hidden transition-all duration-500 border border-gray-100 hover:border-champagne/40 hover:shadow-[0_15px_30px_rgba(230,211,163,0.15)] rounded-2xl flex flex-col justify-between"
    >
      {/* Badges */}
      <div className="absolute top-2 left-2 sm:top-4 sm:left-4 z-10 flex flex-col space-y-1.5 sm:space-y-2">
        {isSoldOut ? (
          <span className="bg-stone-900/90 backdrop-blur-xs text-white text-[7px] sm:text-[8px] font-bold px-2 py-0.5 sm:px-3 sm:py-1 tracking-[0.15em] sm:tracking-[0.2em] uppercase rounded-full shadow-md border border-white/20">
            Sold Out
          </span>
        ) : (
          <>
            {product.isNewArrival && (
              <span className="bg-[#0B2516] text-white text-[7px] sm:text-[8px] font-bold px-2 py-0.5 sm:px-3 sm:py-1 tracking-[0.15em] sm:tracking-[0.2em] uppercase rounded-full shadow-sm">
                New Arrival
              </span>
            )}
            {product.isBestSeller && (
              <span className="bg-[#c9a84c] text-[#0B2516] text-[7px] sm:text-[8px] font-bold px-2 py-0.5 sm:px-3 sm:py-1 tracking-[0.15em] sm:tracking-[0.2em] uppercase rounded-full shadow-sm">
                Bestseller
              </span>
            )}
          </>
        )}
      </div>

      {/* Permanently Visible Action Icons (Wishlist & View Product Details) */}
      <div className="absolute top-2 right-2 sm:top-4 sm:right-4 z-20 flex flex-col space-y-1.5 sm:space-y-2">
        <button
          type="button"
          title={isFavorite ? "Remove from wishlist" : "Add to wishlist"}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleWishlist(product);
          }}
          className={`p-1.5 sm:p-2.5 rounded-full shadow-md backdrop-blur-md transition-all duration-300 ${
            isFavorite
              ? "bg-rose-600 text-white shadow-rose-600/30"
              : "bg-white/90 text-stone-700 hover:bg-[#c9a84c] hover:text-[#0B2516]"
          }`}
        >
          <Heart className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${isFavorite ? "fill-current" : ""}`} />
        </button>
        <Link
          href={productHref}
          title="View product details"
          className="p-1.5 sm:p-2.5 bg-white/90 text-stone-700 rounded-full shadow-md backdrop-blur-md hover:bg-[#0B2516] hover:text-white transition-all duration-300"
        >
          <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
        </Link>
      </div>

      <Link
        href={productHref}
        style={{ position: "relative" }}
        className="relative block overflow-hidden aspect-square cursor-pointer bg-stone-100"
      >
        {!isLoaded && !hasImgError && Boolean(resolvedSrc) && (
          <div className="absolute inset-0 bg-stone-100 animate-pulse pointer-events-none" />
        )}
        <Image
          src={finalSrc}
          alt={product.name}
          fill
          sizes="(max-width: 640px) 48vw, (max-width: 1024px) 33vw, 340px"
          quality={70}
          priority={priority}
          fetchPriority={priority ? "high" : "auto"}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className={`relative z-[1] object-cover w-full h-full transition-transform duration-500 ease-out group-hover:scale-105 ${
            isSoldOut ? "opacity-75 grayscale-[20%]" : ""
          }`}
          onLoad={() => {
            setIsLoaded(true);
          }}
          onError={() => {
            setHasImgError(true);
            setIsLoaded(true);
          }}
        />
        {isSoldOut && (
          <div className="absolute inset-0 z-[2] flex items-center justify-center bg-black/15 pointer-events-none">
            <span className="bg-stone-900/85 backdrop-blur-xs text-white text-[9px] sm:text-[10px] font-serif uppercase tracking-[0.25em] px-3 py-1 sm:px-3.5 sm:py-1.5 rounded-full shadow-md border border-white/20">
              Sold Out
            </span>
          </div>
        )}
      </Link>

      {/* Product Info & Always-Visible Add to Cart / Sold Out Button */}
      <div className="p-3 sm:p-5 flex flex-col items-center text-center flex-grow justify-between space-y-2.5 sm:space-y-4">
        <div className="w-full space-y-1 sm:space-y-1.5">
          <span className="text-[#c9a84c] text-[8px] sm:text-[9px] uppercase tracking-[0.25em] sm:tracking-[0.35em] block font-bold">
            {product.category}
          </span>
          <Link href={productHref} className="block group/title w-full">
            <h3 className="font-serif text-xs sm:text-base text-stone-900 transition-colors duration-300 group-hover/title:text-[#c9a84c] font-medium">
              {product.name}
            </h3>
          </Link>
        </div>

        <div className="w-full space-y-2 sm:space-y-3 pt-2 border-t border-stone-100">
          {/* Price Display */}
          <div className="flex items-baseline justify-center space-x-1.5 sm:space-x-2.5">
            {product.oldPrice && (
              <span className="text-stone-400 line-through text-[10px] sm:text-xs font-medium">
                ₹{formatPrice(product.oldPrice)}
              </span>
            )}
            <span className="text-[#0B2516] font-serif text-sm sm:text-lg font-bold">
              ₹{formatPrice(product.price)}
            </span>
          </div>

          {/* Action Button: Sold Out or Add to Cart */}
          {isSoldOut ? (
            <button
              type="button"
              disabled
              className="w-full bg-stone-200 text-stone-500 py-2 px-1.5 sm:py-3 sm:px-4 rounded-full text-[8px] sm:text-[9px] uppercase tracking-tight sm:tracking-[0.25em] font-bold flex items-center justify-center space-x-1 sm:space-x-2 cursor-not-allowed opacity-85 shadow-none"
            >
              <span className="font-bold whitespace-nowrap">Sold Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                addToCart(product);
              }}
              className="relative overflow-hidden w-full bg-gradient-to-r from-[#0B2516] to-[#164228] text-white py-2 px-1.5 sm:py-3 sm:px-4 rounded-full text-[8px] sm:text-[9px] uppercase tracking-tight sm:tracking-[0.25em] font-bold shadow-md hover:shadow-xl hover:from-[#c9a84c] hover:to-[#e5ca78] hover:text-[#0B2516] transition-all duration-300 flex items-center justify-center space-x-1 sm:space-x-2 group/btn cursor-pointer whitespace-nowrap"
            >
              <span className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-1000 -translate-x-full group-hover/btn:translate-x-full" />
              <ShoppingBag className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 transition-transform duration-300 group-hover/btn:scale-110" />
              <span className="relative z-10 font-bold whitespace-nowrap">Add to Cart</span>
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
});

ProductCard.displayName = "ProductCard";
