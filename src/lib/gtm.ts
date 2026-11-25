declare global {
  interface Window {
    dataLayer: Record<string, any>[];
  }
}

export const pushEcommerceEvent = (
  eventName: string,
  ecommerceData: Record<string, any>
) => {
  if (typeof window === "undefined") return;

  window.dataLayer = window.dataLayer || [];

  window.dataLayer.push({
    ecommerce: null,
  });

  window.dataLayer.push({
    event: eventName,
    ecommerce: ecommerceData,
  });
};