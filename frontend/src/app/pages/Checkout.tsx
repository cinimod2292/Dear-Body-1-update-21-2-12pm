import { rememberPendingPurchase, trackAddPaymentInfo, trackAddShippingInfo, trackPurchase } from "../lib/analytics";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Check, Lock, ArrowLeft, Truck, Tag } from "lucide-react";
import { useCart } from "../context/CartContext";
import logoImage from "../../assets/2f83d3b5e95347ddf4ffa7687e1ec032dc27ba54.png";
import { API_BASE } from "../admin/api/client";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { formatRand } from "../lib/currency";
import { fetchCmsBootstrap } from "../lib/cms";
import { CheckoutDeliveryType, firstMethodIdForDeliveryType, methodsForDeliveryType } from "./checkout-shipping";
import { useSEO } from "../lib/seo";

type Step = "contact" | "shipping" | "payment" | "confirm";

type SavedAddress = {
  id: string;
  recipientName?: string | null;
  phone?: string | null;
  line1: string;
  line2?: string | null;
  suburb?: string | null;
  city: string;
  state?: string | null;
  postalCode: string;
  country: string;
  isDefaultShipping: boolean;
};

type CollectionAddress = {
  line1: string;
  line2?: string | null;
  suburb?: string | null;
  city: string;
  state?: string | null;
  postalCode: string;
  country: string;
};

type StoreShippingMethod = {
  id: string;
  name: string;
  price: number;
  description?: string | null;
  type: "DELIVERY" | "COLLECTION";
  collectionAddress?: CollectionAddress | null;
};

type PudoLocker = {
  lockerCode: string;
  name: string;
  address: string;
  city: string;
  province?: string;
  postalCode?: string;
};

type PudoShippingOption = {
  price: number;
  packageCode: string;
  packageLabel: string;
  dimensions: string;
  serviceCode: string;
} | null;

type QuoteTotals = {
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  taxAmount: number;
  totalAmount: number;
  shippingMethodId: string | null;
  shippingMethodInvalid: boolean;
  freeShippingEnabled: boolean;
  freeShippingThreshold: number;
  freeShippingRemaining: number | null;
  freeShippingApplied?: boolean;
  shippingMethods: StoreShippingMethod[];
};
type PaymentGatewayOption = { id: "stitch" | "payfast"; label: string };

function formatLockerAddress(locker: { address?: string; city?: string; postalCode?: string }): string {
  return [locker.address, locker.city, locker.postalCode].map((p) => (p || "").trim()).filter(Boolean).join(", ");
}

function normalizeCountry(value: string | null | undefined): string {
  if (!value) return "";
  const raw = value.trim();
  if (!raw) return "";
  const normalized = raw.toLowerCase().replace(/[\s_-]+/g, " ");
  if (normalized === "za" || normalized === "south africa") return "South Africa";
  if (normalized === "us" || normalized === "usa" || normalized === "united states" || normalized === "united states of america") return "United States";
  return raw;
}

export default function Checkout() {
  useSEO({ title: "Secure Checkout", noIndex: true });
  const { cartItems, cartTotal, cartCount, clearCart } = useCart();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState<Step>("contact");
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [processingPayment, setProcessingPayment] = useState(false);
  const [processingTimedOut, setProcessingTimedOut] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [orderInfo, setOrderInfo] = useState<{
    id: string;
    orderNumber: string;
    paymentStatus: string;
    status: string;
    checkoutUrl?: string | null;
    shippingMethod?: { id: string; name: string; type: "DELIVERY" | "COLLECTION" } | null;
    collectionAddress?: CollectionAddress | null;
  } | null>(null);
  const { customer, token } = useCustomerAuth();
  const [shippingMethods, setShippingMethods] = useState<StoreShippingMethod[]>([]);
  const [shippingMethodsLoaded, setShippingMethodsLoaded] = useState(false);
  const [selectedShippingMethodId, setSelectedShippingMethodId] = useState<string>("");
  const [pudoEnabled, setPudoEnabled] = useState(false);
  const [pudoAllowCustomerSelection, setPudoAllowCustomerSelection] = useState(false);
  const [pudoDoorDeliveryEnabled, setPudoDoorDeliveryEnabled] = useState(false);
  const [pudoShippingOptions, setPudoShippingOptions] = useState<{ locker: PudoShippingOption; door: PudoShippingOption } | null>(null);
  const [deliveryType, setDeliveryType] = useState<CheckoutDeliveryType>("home");
  const [pudoLockerSearch, setPudoLockerSearch] = useState("");
  const [pudoLockers, setPudoLockers] = useState<PudoLocker[]>([]);
  const [pudoLockersLoading, setPudoLockersLoading] = useState(false);
  const [selectedPudoLocker, setSelectedPudoLocker] = useState<PudoLocker | null>(null);
  const [quote, setQuote] = useState<QuoteTotals | null>(null);
  const [promoCode, setPromoCode] = useState("");
  const [appliedPromoCode, setAppliedPromoCode] = useState("");
  const [promoError, setPromoError] = useState("");
  const [promoApplying, setPromoApplying] = useState(false);
  const deliveryMethods = methodsForDeliveryType(shippingMethods, "home");
  const collectionMethods = methodsForDeliveryType(shippingMethods, "collection");
  const visibleManualMethods = methodsForDeliveryType(shippingMethods, deliveryType);
  const selectedShippingMethod = shippingMethods.find((m) => m.id === selectedShippingMethodId);
  const isCollection = deliveryType === "collection";
  const showHomeOption = deliveryMethods.length > 0;
  const showCollectionOption = collectionMethods.length > 0;
  const showLockerOption = pudoEnabled && !!pudoShippingOptions?.locker && pudoAllowCustomerSelection;
  const showDoorOption = pudoEnabled && !!pudoShippingOptions?.door && pudoDoorDeliveryEnabled;
  const showReceiveMethodSelector = showCollectionOption || showLockerOption || showDoorOption;
  const isPudoDelivery = deliveryType === "pudo-locker" || deliveryType === "pudo-door";
  const pudoPrice = deliveryType === "pudo-locker"
    ? (pudoShippingOptions?.locker?.price ?? null)
    : deliveryType === "pudo-door"
      ? (pudoShippingOptions?.door?.price ?? null)
      : null;
  const receiveOptionCount = (showHomeOption ? 1 : 0) + (showCollectionOption ? 1 : 0) + (showLockerOption ? 1 : 0) + (showDoorOption ? 1 : 0);
  const shipping = useMemo(() => {
    if (quote?.freeShippingApplied === true && quote.freeShippingEnabled) return 0;
    if (selectedShippingMethodId && selectedShippingMethod) return Number(selectedShippingMethod.price ?? 0);
    if (quote?.shippingMethodId && quote.shippingMethodId === selectedShippingMethodId) return Number(quote.shippingAmount ?? 0);
    return Number(quote?.shippingAmount ?? 0);
  }, [quote?.freeShippingApplied, quote?.shippingAmount, quote?.shippingMethodId, selectedShippingMethodId, selectedShippingMethod]);
  const subtotalForDisplay = Number(quote?.subtotalAmount ?? cartTotal);
  const discountForDisplay = Number(quote?.discountAmount ?? 0);
  const taxForDisplay = Number(quote?.taxAmount ?? 0);
  const total = isPudoDelivery && pudoPrice !== null
    ? subtotalForDisplay - discountForDisplay + pudoPrice + taxForDisplay
    : Number(quote?.totalAmount ?? (subtotalForDisplay - discountForDisplay + shipping + taxForDisplay));
  const summaryShippingDisplay = (() => {
    if (isPudoDelivery) return pudoPrice !== null ? formatRand(pudoPrice) : "TBC";
    if (!selectedShippingMethodId) return "TBC";
    if (quote?.freeShippingApplied === true && quote.freeShippingEnabled) return "FREE";
    if (quote && !quote.shippingMethodInvalid && quote.shippingMethodId === selectedShippingMethodId) {
      return formatRand(Number(quote.shippingAmount ?? 0));
    }
    if (selectedShippingMethod) return formatRand(Number(selectedShippingMethod.price ?? 0));
    return "TBC";
  })();
  const shippingSelectionRequired = !(quote?.freeShippingApplied === true && quote.freeShippingEnabled);
  const canProceedToPayment = isPudoDelivery
    ? (pudoPrice !== null && (deliveryType !== "pudo-locker" || !!selectedPudoLocker))
    : (!shippingSelectionRequired || !!selectedShippingMethodId);

  const [form, setForm] = useState({
    firstName: "", lastName: "", email: "", phone: "",
    unit: "", address: "", suburb: "", city: "", state: "", zip: "", country: "South Africa",
    sameAsShipping: true,
  });
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [shippingStepError, setShippingStepError] = useState<string | null>(null);
  const [gatewayOptions, setGatewayOptions] = useState<PaymentGatewayOption[]>([]);
  const [selectedGateway, setSelectedGateway] = useState<"stitch" | "payfast" | "">("");
  const [logoUrl, setLogoUrl] = useState("");
  const [logo2xUrl, setLogo2xUrl] = useState("");

  const update = (key: string, value: string | boolean) => setForm(f => ({ ...f, [key]: value }));

  const steps: { key: Step; label: string }[] = [
    { key: "contact", label: "Contact" },
    { key: "shipping", label: "Shipping" },
    { key: "payment", label: "Payment" },
  ];

  const stepIndex = steps.findIndex(s => s.key === step);

  const returnUrl = useMemo(() => `${window.location.origin}/checkout`, []);
  const returnOrderId = searchParams.get("orderId");
  const returnCancelled = Boolean(searchParams.get("cancelled"));

  useEffect(() => {
    document.title = "Checkout — Dear Body";
    fetchCmsBootstrap()
      .then((bootstrap) => {
        setLogoUrl(bootstrap.siteConfig.branding.logoUrl || bootstrap.siteConfig.header.logoUrl || "");
        setLogo2xUrl(bootstrap.siteConfig.branding.logo2xUrl || bootstrap.siteConfig.header.logo2xUrl || "");
      })
      .catch(() => undefined);
  }, []);
  const finalizeSuccessfulCheckout = useCallback((orderId: string, _source: "initial_load" | "poll") => {
    trackPurchase(orderId);
    setProcessingPayment(false);
    setOrderPlaced(true);
    clearCart("checkout_success");
  }, [clearCart]);

  const loadExistingOrder = async (orderId: string) => {
    const url = token
      ? `${API_BASE}/store/orders/${orderId}`
      : `${API_BASE}/store/orders/${orderId}/payment-status`;
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(url, { headers });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.data) throw new Error(payload?.error?.message || "Failed to load order");
    const o = payload.data;
    setOrderInfo({
      id: o.id,
      orderNumber: o.orderNumber,
      paymentStatus: o.paymentStatus,
      status: o.status,
      checkoutUrl: null,
      shippingMethod: o.shippingMethod ?? null,
      collectionAddress: o.collectionAddress ?? null,
    });

    // Restore the delivery context that was lost when the payment gateway
    // redirect unloaded the page. Without this, the confirmation screen falls
    // back to default in-memory state and shows the generic shipping address
    // ("South Africa") instead of the chosen PUDO locker / delivery address.
    if (o.shippingMethod?.id) setSelectedShippingMethodId(o.shippingMethod.id);
    if (o.shippingMethod?.type === "COLLECTION") {
      setDeliveryType("collection");
    } else if (o.pudoDeliveryType === "locker") {
      setDeliveryType("pudo-locker");
      setSelectedPudoLocker({
        lockerCode: o.pudoLockerCode || "",
        name: o.pudoLockerName || o.pudoLockerCode || "",
        address: o.pudoLockerAddress || "",
        city: "",
      });
    } else if (o.pudoDeliveryType === "door") {
      setDeliveryType("pudo-door");
    }
    if (o.shippingAddress) {
      const a = o.shippingAddress;
      setForm((f) => ({
        ...f,
        firstName: a.firstName || f.firstName,
        lastName: a.lastName || f.lastName,
        unit: a.line2 || f.unit,
        address: a.line1 || f.address,
        suburb: a.suburb || f.suburb,
        city: a.city || f.city,
        state: a.state || f.state,
        zip: a.postalCode || f.zip,
        country: normalizeCountry(a.country) || f.country,
      }));
    }

    if (o.paymentStatus === "PAID") {
      finalizeSuccessfulCheckout(orderId, "initial_load");
      return;
    }
    setOrderPlaced(false);
    setProcessingPayment(["AWAITING_PAYMENT", "PENDING"].includes(o.paymentStatus));
  };

  useEffect(() => {
    if (!returnOrderId) return;
    loadExistingOrder(returnOrderId).catch(() => undefined);
  }, [returnOrderId, token, finalizeSuccessfulCheckout]);

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE}/store/shipping-methods`).then((r) => r.json()).catch(() => null),
      fetch(`${API_BASE}/store/payments/gateways`).then((r) => r.json()).catch(() => null),
      fetch(`${API_BASE}/store/pudo/config`).then((r) => r.json()).catch(() => null),
    ]).then(([shippingPayload, gatewayPayload, pudoPayload]) => {
      setShippingMethods((shippingPayload?.data || []) as StoreShippingMethod[]);
      setShippingMethodsLoaded(true);

      const options = (gatewayPayload?.data?.enabledGateways || []) as PaymentGatewayOption[];
      setGatewayOptions(options);
      if (options.length) {
        const preferred = gatewayPayload?.data?.preferredGateway as "stitch" | "payfast" | undefined;
        setSelectedGateway((current) => current || preferred || options[0].id);
      }

      if (pudoPayload) {
        setPudoEnabled(Boolean(pudoPayload?.data?.enabled));
        setPudoAllowCustomerSelection(Boolean(pudoPayload?.data?.allowCustomerLockerSelection));
        setPudoDoorDeliveryEnabled(Boolean(pudoPayload?.data?.doorDeliveryEnabled));
      }
    });
  }, []);

  useEffect(() => {
    if (!pudoEnabled || cartCount === 0) { setPudoShippingOptions(null); return; }
    fetch(`${API_BASE}/store/pudo/shipping-options?itemCount=${cartCount}`)
      .then((r) => r.json())
      .then((payload) => setPudoShippingOptions(payload?.data ?? null))
      .catch(() => setPudoShippingOptions(null));
  }, [pudoEnabled, cartCount]);

  // Auto-select first PUDO option when manual shipping is disabled
  useEffect(() => {
    if (!pudoShippingOptions || !shippingMethodsLoaded || shippingMethods.length > 0 || deliveryType !== "home") return;
    if (showLockerOption) setDeliveryType("pudo-locker");
    else if (showDoorOption) setDeliveryType("pudo-door");
  }, [pudoShippingOptions, shippingMethodsLoaded, shippingMethods.length, deliveryType, showLockerOption, showDoorOption]);

  useEffect(() => {
    if (!shippingMethodsLoaded) return;

    if (deliveryType === "home" && !showHomeOption && showCollectionOption) {
      setDeliveryType("collection");
      setSelectedShippingMethodId(firstMethodIdForDeliveryType(shippingMethods, "collection"));
      return;
    }

    if (deliveryType === "collection" && !showCollectionOption && showHomeOption) {
      setDeliveryType("home");
      setSelectedShippingMethodId(firstMethodIdForDeliveryType(shippingMethods, "home"));
    }
  }, [deliveryType, shippingMethods, shippingMethodsLoaded, showCollectionOption, showHomeOption]);

  const searchPudoLockers = async () => {
    setPudoLockersLoading(true);
    try {
      const q = pudoLockerSearch.trim() ? `?search=${encodeURIComponent(pudoLockerSearch.trim())}` : "";
      const res = await fetch(`${API_BASE}/store/pudo/lockers${q}`);
      const payload = await res.json();
      setPudoLockers((payload?.data as PudoLocker[]) ?? []);
    } catch {
      setPudoLockers([]);
    } finally {
      setPudoLockersLoading(false);
    }
  };

  useEffect(() => {
    if (cartItems.length === 0) return;
    const items = cartItems
      .filter(({ product }) => !!product.backendVariantId)
      .map(({ product, quantity }) => ({ variantId: product.backendVariantId!, quantity }));
    if (!items.length) return;
    fetch(`${API_BASE}/store/cart/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items,
        shippingMethodId: selectedShippingMethodId || undefined,
        shippingAddress: isCollection ? undefined : { country: form.country, state: form.state || undefined },
        couponCode: appliedPromoCode || undefined,
      }),
    })
      .then((r) => r.json())
      .then((payload) => {
        const q = payload?.data as QuoteTotals | undefined;
        if (!q) return;
        setQuote(q);
        setShippingMethods(q.shippingMethods || []);
        if (q.shippingMethodInvalid) {
          setSelectedShippingMethodId("");
          setShippingStepError("Please select a shipping method to continue.");
        }
        else if (q.shippingMethodId && q.shippingMethodId !== selectedShippingMethodId) setSelectedShippingMethodId(q.shippingMethodId);
      })
      .catch(() => undefined);
  }, [cartItems, selectedShippingMethodId, form.country, form.state, isCollection, appliedPromoCode]);

  useEffect(() => {
    if (!selectedShippingMethodId) return;
    const methodStillAvailable = shippingMethods.some((method) => method.id === selectedShippingMethodId);
    if (!methodStillAvailable) {
      setSelectedShippingMethodId("");
      setShippingStepError("Please select a shipping method to continue.");
    }
  }, [shippingMethods, selectedShippingMethodId]);


  const handlePromo = async (e: FormEvent) => {
    e.preventDefault();
    const code = promoCode.trim();
    if (!code || promoApplying) return;

    const items = cartItems
      .filter(({ product }) => !!product.backendVariantId)
      .map(({ product, quantity }) => ({ variantId: product.backendVariantId!, quantity }));
    if (!items.length) return;

    setPromoApplying(true);
    setPromoError("");
    try {
      const res = await fetch(`${API_BASE}/store/cart/quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          shippingMethodId: selectedShippingMethodId || undefined,
          shippingAddress: isCollection ? undefined : { country: form.country, state: form.state || undefined },
          couponCode: code,
        }),
      });
      const payload = await res.json().catch(() => null);
      const q = payload?.data as QuoteTotals | undefined;
      if (res.ok && q && Number(q.discountAmount) > 0) {
        setAppliedPromoCode(code);
        setPromoCode(code);
        setQuote(q);
      } else {
        setAppliedPromoCode("");
        setPromoError("Invalid, expired, or ineligible promo code.");
      }
    } catch {
      setPromoError("Unable to validate promo code. Please try again.");
    } finally {
      setPromoApplying(false);
    }
  };

  const removePromo = () => {
    setAppliedPromoCode("");
    setPromoCode("");
    setPromoError("");
  };


  const [guestCheckoutEnabled, setGuestCheckoutEnabled] = useState(true);

  useEffect(() => {
    fetch(`${API_BASE}/store/settings/checkout`)
      .then((r) => r.json())
      .then((payload) => {
        if (typeof payload?.data?.guestCheckoutEnabled === "boolean") setGuestCheckoutEnabled(payload.data.guestCheckoutEnabled);
      })
      .catch(() => undefined);
  }, []);

  // Redirect guests to login if guest checkout is disabled
  useEffect(() => {
    if (!customer && guestCheckoutEnabled === false) {
      navigate(`/account/login?next=${encodeURIComponent("/checkout")}`);
    }
  }, [customer, guestCheckoutEnabled, navigate]);

  useEffect(() => {
    if (!token) return;

    fetch(`${API_BASE}/store/account/profile`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((payload) => {
        const profile = payload?.data;
        if (!profile) return;
        setForm((prev) => ({
          ...prev,
          firstName: prev.firstName || profile.firstName || "",
          lastName: prev.lastName || profile.lastName || "",
          email: prev.email || customer?.email || profile.email || "",
          phone: prev.phone || profile.phone || "",
        }));
      })
      .catch(() => undefined);

    fetch(`${API_BASE}/store/account/addresses`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((payload) => {
        const addresses = (payload?.data || []) as SavedAddress[];
        setSavedAddresses(addresses);
        const preferred = addresses.find((a) => a.isDefaultShipping) || addresses[0];
        if (!preferred) return;
        setSelectedAddressId(preferred.id);
        setForm((prev) => ({
          ...prev,
          unit: prev.unit || preferred.line2 || "",
          address: prev.address || preferred.line1,
          suburb: prev.suburb || preferred.suburb || "",
          city: prev.city || preferred.city,
          state: prev.state || preferred.state || "",
          zip: prev.zip || preferred.postalCode,
          country: preferred.country ? normalizeCountry(preferred.country) : prev.country,
          phone: prev.phone || preferred.phone || "",
        }));
      })
      .catch(() => undefined);
  }, [token, customer?.email]);


  useEffect(() => {
    if (!processingPayment) return;
    const orderId = returnOrderId;
    if (!orderId) return;

    let attempts = 0;
    setProcessingTimedOut(false);
    const timer = window.setInterval(async () => {
      attempts += 1;
      try {
        const statusUrl = token
          ? `${API_BASE}/store/orders/${orderId}`
          : `${API_BASE}/store/orders/${orderId}/payment-status`;
        const res = await fetch(statusUrl, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
        const payload = await res.json().catch(() => null);
        if (!res.ok || !payload?.data) return;
        const status = payload.data.paymentStatus;
        setOrderInfo((prev) => prev ? { ...prev, paymentStatus: status, status: payload.data.status } : prev);
        if (status === "PAID") {
          finalizeSuccessfulCheckout(orderId, "poll");
        }
        if (status === "FAILED") {
          setProcessingPayment(false);
        }
        if (attempts >= 20) {
          setProcessingTimedOut(true);
          setProcessingPayment(false);
        }
      } catch {}
    }, 3000);

    return () => window.clearInterval(timer);
  }, [processingPayment, returnOrderId, returnCancelled, token, finalizeSuccessfulCheckout]);

  const applySavedAddress = (addressId: string) => {
    setSelectedAddressId(addressId);
    const selected = savedAddresses.find((address) => address.id === addressId);
    if (!selected) return;
    setForm((prev) => ({
      ...prev,
      unit: selected.line2 || "",
      address: selected.line1,
      suburb: selected.suburb || "",
      city: selected.city,
      state: selected.state || "",
      zip: selected.postalCode,
      country: normalizeCountry(selected.country),
      phone: selected.phone || prev.phone,
    }));
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setCheckoutError(null);
    try {
      setSubmitting(true);

      if (!canProceedToPayment) {
        throw new Error("Please select a shipping method to continue.");
      }
      trackAddPaymentInfo(cartItems, selectedGateway || "unknown");

      const resolveRes = await fetch(`${API_BASE}/store/checkout/resolve-items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cartItems.map(({ product, quantity }) => ({
            variantId: product.variantId as string,
            productId: product.id,
            quantity,
          })),
        }),
      });
      const resolvePayload = await resolveRes.json().catch(() => null);
      if (!resolveRes.ok) throw new Error(resolvePayload?.error?.message || "Unable to resolve product variants for checkout");

      const cartRes = await fetch(`${API_BASE}/store/cart`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currency: "ZAR" }),
      });
      const cartPayload = await cartRes.json().catch(() => null);
      if (!cartRes.ok) throw new Error(cartPayload?.error?.message || "Failed to create checkout cart");
      const cartId = cartPayload?.data?.id as string | undefined;
      if (!cartId) throw new Error("Checkout cart missing");

      await Promise.all(
        (resolvePayload.data.items as Array<{ variantId: string; quantity: number }>).map(async (item) => {
          const addRes = await fetch(`${API_BASE}/store/cart/${cartId}/items`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ variantId: item.variantId, quantity: item.quantity }),
          });
          if (!addRes.ok) {
            const payload = await addRes.json().catch(() => null);
            throw new Error(payload?.error?.message || "Failed to add item to checkout cart");
          }
        })
      );

      const isPudoLocker = deliveryType === "pudo-locker" && !!selectedPudoLocker;
      const isPudoDoor = deliveryType === "pudo-door";
      const isPudo = isPudoLocker || isPudoDoor;
      const checkoutRes = await fetch(`${API_BASE}/store/checkout/${cartId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          email: form.email || customer?.email || "",
          shippingMethodId: isPudo ? undefined : (selectedShippingMethodId || undefined),
          shippingAddress: isPudoLocker || isCollection ? undefined : {
            firstName: form.firstName,
            lastName: form.lastName,
            phone: form.phone,
            line1: form.address,
            line2: form.unit || undefined,
            suburb: form.suburb || undefined,
            city: form.city,
            state: form.state,
            postalCode: form.zip,
            country: form.country,
          },
          pudoLockerCode: isPudoLocker ? selectedPudoLocker!.lockerCode : undefined,
          pudoLockerName: isPudoLocker ? selectedPudoLocker!.name : undefined,
          pudoLockerAddress: isPudoLocker ? (formatLockerAddress(selectedPudoLocker!) || undefined) : undefined,
          pudoDeliveryType: isPudo ? (isPudoLocker ? "locker" : "door") : undefined,
          pudoShippingAmount: isPudo && pudoPrice !== null ? pudoPrice : undefined,
          couponCode: appliedPromoCode || undefined,
          payment: {
            gateway: selectedGateway || undefined,
            returnUrl,
            cancelUrl: `${returnUrl}?cancelled=1`,
          },
        }),
      });
      const checkoutPayload = await checkoutRes.json().catch(() => null);
      if (!checkoutRes.ok) throw new Error(checkoutPayload?.error?.message || "Checkout failed");

      const order = checkoutPayload?.data?.order;
      const payment = checkoutPayload?.data?.payment;
      if (!order?.id) throw new Error("Order creation failed");
      rememberPendingPurchase({
        orderId: order.id,
        orderNumber: order.orderNumber,
        total: Number(order.totalAmount ?? total),
        shipping: Number(order.shippingAmount ?? (isPudo ? pudoPrice : shipping) ?? 0),
        tax: Number(order.taxAmount ?? taxForDisplay),
        coupon: appliedPromoCode || undefined,
        lines: cartItems,
      });
      if (order.paymentStatus === "PAID") trackPurchase(order.id);
      const finalReturnUrl = `${window.location.origin}/checkout?orderId=${order.id}`;
      if (payment && !payment.checkoutUrl) {
        const retryRes = await fetch(`${API_BASE}/store/orders/${order.id}/payments/initiate`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ gateway: selectedGateway || undefined, returnUrl: finalReturnUrl, cancelUrl: `${window.location.origin}/checkout?orderId=${order.id}&cancelled=1` }),
        });
        const retryPayload = await retryRes.json().catch(() => null);
        if (retryRes.ok && retryPayload?.data?.checkoutUrl) {
          window.location.href = retryPayload.data.checkoutUrl;
          return;
        }
      }

      setOrderInfo({
        id: order.id,
        orderNumber: order.orderNumber,
        paymentStatus: order.paymentStatus,
        status: order.status,
        checkoutUrl: payment?.checkoutUrl ?? null,
        shippingMethod: selectedShippingMethod ? { id: selectedShippingMethod.id, name: selectedShippingMethod.name, type: selectedShippingMethod.type } : null,
        collectionAddress: isCollection ? selectedShippingMethod?.collectionAddress ?? null : null,
      });
      setProcessingPayment(order.paymentStatus !== "PAID");
      setOrderPlaced(order.paymentStatus === "PAID");

      if (payment?.checkoutUrl) {
        window.location.href = payment.checkoutUrl;
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "Checkout failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (cartCount === 0 && !orderPlaced && !searchParams.get("orderId")) {
    navigate("/shop");
    return null;
  }

  if (processingPayment) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4 py-20">
        <div className="max-w-md w-full text-center bg-white rounded-2xl p-8 shadow-sm">
          <h1 className="text-2xl font-black mb-3">Processing payment…</h1>
          <p className="text-gray-500 text-sm">We are waiting for payment confirmation. This may take a few seconds.</p>
          {searchParams.get("cancelled") ? <p className="text-amber-600 text-sm mt-3">Payment was cancelled. You can retry payment from your account.</p> : null}
          <Link to="/account" className="inline-block mt-5 text-pink-600 text-sm">Go to My Account</Link>
        </div>
      </div>
    );
  }


  if (processingTimedOut) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4 py-20">
        <div className="max-w-md w-full text-center bg-white rounded-2xl p-8 shadow-sm">
          <h1 className="text-2xl font-black mb-3">Payment confirmation delayed</h1>
          <p className="text-gray-500 text-sm">We have not received webhook confirmation yet. Your order is safe; please check My Account and retry payment if needed.</p>
          <Link to="/account" className="inline-block mt-5 text-pink-600 text-sm">Go to My Account</Link>
        </div>
      </div>
    );
  }

  if (orderPlaced) {
    const isLockerConfirm = deliveryType === "pudo-locker";
    const isDoorConfirm = deliveryType === "pudo-door";
    const isCollectionConfirm = orderInfo?.shippingMethod?.type === "COLLECTION" || isCollection;
    const confirmationCollectionAddress = orderInfo?.collectionAddress ?? selectedShippingMethod?.collectionAddress ?? null;
    const deliveryLabel = isLockerConfirm ? "PUDO Locker Collection" : isDoorConfirm ? "PUDO Door Delivery" : isCollectionConfirm ? (orderInfo?.shippingMethod?.name || selectedShippingMethod?.name || "Collection") : "Home Delivery";
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4 py-20">
        <div className="max-w-md w-full text-center">
          <div className="w-24 h-24 rounded-full bg-gradient-to-br from-green-400 to-emerald-500 flex items-center justify-center mx-auto mb-6 shadow-xl shadow-green-200">
            <Check size={44} className="text-white" strokeWidth={3} />
          </div>
          <div className="h-2 bg-gradient-to-r from-pink-500 via-orange-400 to-yellow-400 rounded-full mb-8" />
          <h1 className="text-gray-900 mb-3" style={{ fontSize: "2rem", fontWeight: 900 }}>Order Confirmed! 🎉</h1>
          <p className="text-gray-500 mb-2">
            Thank you for your order! We're getting your goodies ready.
          </p>
          <p className="text-gray-400 text-sm mb-6">
            Order <strong>#{orderInfo?.orderNumber}</strong> · Confirmation sent to <strong>{customer?.email || form.email || "your email"}</strong>
          </p>

          <div className="bg-white rounded-2xl p-6 shadow-sm mb-6 text-left space-y-4">
            {/* Delivery type */}
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-pink-100 flex items-center justify-center shrink-0">
                <Truck size={17} className="text-pink-500" />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Delivery Method</p>
                <p className="font-bold text-gray-900">{deliveryLabel}</p>
              </div>
            </div>

            <div className="border-t border-gray-100" />

            {/* Delivery destination */}
            {isCollectionConfirm && confirmationCollectionAddress ? (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Collection Address</p>
                <p className="font-semibold text-gray-900">{confirmationCollectionAddress.line1}</p>
                {confirmationCollectionAddress.line2 ? <p className="text-sm text-gray-500">{confirmationCollectionAddress.line2}</p> : null}
                <p className="text-sm text-gray-500">{[confirmationCollectionAddress.suburb, confirmationCollectionAddress.city, confirmationCollectionAddress.state, confirmationCollectionAddress.postalCode].filter(Boolean).join(", ")}</p>
                <p className="text-sm text-gray-500">{confirmationCollectionAddress.country}</p>
                <p className="text-xs text-gray-400 mt-1">We will let you know when your order is ready to collect.</p>
              </div>
            ) : isLockerConfirm && selectedPudoLocker ? (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Locker Location</p>
                <p className="font-semibold text-gray-900">{selectedPudoLocker.name}</p>
                {(selectedPudoLocker.address || selectedPudoLocker.city) && (
                  <p className="text-sm text-gray-500">{[selectedPudoLocker.address, selectedPudoLocker.city].filter(Boolean).join(", ")}{selectedPudoLocker.postalCode ? `, ${selectedPudoLocker.postalCode}` : ""}</p>
                )}
                <p className="text-xs text-gray-400 mt-1">You will receive a notification when your parcel is ready to collect.</p>
              </div>
            ) : isDoorConfirm ? (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Delivery Address</p>
                {form.unit && <p className="text-sm text-gray-500">{form.unit}</p>}
                <p className="font-semibold text-gray-900">{form.address}</p>
                <p className="text-sm text-gray-500">{[form.suburb, form.city, form.zip].filter(Boolean).join(", ")}</p>
                <p className="text-sm text-gray-500">{form.country}</p>
              </div>
            ) : (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Delivery Address</p>
                {form.unit && <p className="text-sm text-gray-500">{form.unit}</p>}
                <p className="font-semibold text-gray-900">{form.address}</p>
                <p className="text-sm text-gray-500">{[form.suburb, form.city, form.zip].filter(Boolean).join(", ")}</p>
                <p className="text-sm text-gray-500">{form.country}</p>
              </div>
            )}

            <div className="border-t border-gray-100" />
            <p className="text-xs text-gray-400">{isCollectionConfirm ? "We will notify you when your order is ready for collection." : "Estimated delivery: 3–5 business days"}</p>
          </div>

          <div className="flex flex-col gap-3">
            <Link
              to={orderInfo?.id ? `/account/orders/${orderInfo.id}` : "/account"}
              className="w-full py-4 bg-gradient-to-r from-pink-500 to-orange-500 text-white rounded-full font-bold flex items-center justify-center hover:opacity-90 transition-opacity"
            >
              View My Order
            </Link>
            <Link
              to="/shop"
              className="w-full py-4 border-2 border-gray-200 text-gray-700 rounded-full font-bold flex items-center justify-center hover:border-pink-300 transition-colors"
            >
              Continue Shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-100 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 flex items-center justify-between">
          <Link to="/cart" className="flex items-center gap-2 text-gray-500 hover:text-pink-500 text-sm font-medium transition-colors">
            <ArrowLeft size={16} /> Back to Cart
          </Link>
          <div className="flex items-center gap-2">
            <img
              src={logoUrl || logoImage}
              srcSet={logo2xUrl ? `${logoUrl || logoImage} 1x, ${logo2xUrl} 2x` : undefined}
              alt="Dear Body"
              className="h-9 w-auto object-contain"
            />
          </div>
          <div className="flex items-center gap-1 text-gray-400 text-sm">
            <Lock size={14} />
            <span className="hidden sm:inline">Secure Checkout</span>
          </div>
        </div>
      </div>

      {/* Step Indicator */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-4">
        <div className="flex items-center gap-2">
          {steps.map((s, i) => (
            <div key={s.key} className="flex items-center gap-2">
              <div className={`flex items-center gap-2 ${i <= stepIndex ? "text-pink-500" : "text-gray-400"}`}>
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black ${i < stepIndex ? "bg-green-500 text-white" : i === stepIndex ? "bg-gradient-to-br from-pink-500 to-orange-400 text-white" : "bg-gray-200 text-gray-500"}`}>
                  {i < stepIndex ? <Check size={13} /> : i + 1}
                </div>
                <span className="font-bold text-sm hidden sm:inline">{s.label}</span>
              </div>
              {i < steps.length - 1 && <div className={`h-0.5 flex-1 min-w-6 ${i < stepIndex ? "bg-green-400" : "bg-gray-200"}`} />}
            </div>
          ))}
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

          {/* Form */}
          <div className="lg:col-span-2">

            {/* CONTACT */}
            {step === "contact" && (
              <div className="bg-white rounded-2xl p-6 shadow-sm">
                <h2 className="font-black text-gray-900 text-xl mb-2">Contact Information</h2>
                {!customer && (
                  <p className="text-sm text-gray-500 mb-6">
                    Checking out as guest.{" "}
                    <Link to={`/account/login?next=${encodeURIComponent("/checkout")}`} className="text-pink-500 hover:underline font-medium">
                      Sign in
                    </Link>{" "}
                    to use saved addresses and track your order.
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {[
                    { key: "firstName", label: "First Name", placeholder: "Jane", type: "text" },
                    { key: "lastName", label: "Last Name", placeholder: "Doe", type: "text" },
                    { key: "email", label: "Email Address", placeholder: "jane@example.com", type: "email", full: true },
                    { key: "phone", label: "Phone Number", placeholder: "+27 82 000 0000", type: "tel" },
                  ].map(field => (
                    <div key={field.key} className={field.full ? "sm:col-span-2" : ""}>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">{field.label}</label>
                      <input
                        type={field.type}
                        value={(form as any)[field.key]}
                        onChange={e => update(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-pink-400 text-gray-800 transition-colors"
                      />
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => setStep("shipping")}
                  className="mt-6 w-full py-4 bg-gradient-to-r from-pink-500 to-orange-500 text-white rounded-full font-bold hover:opacity-90 transition-opacity"
                >
                  Continue to Shipping
                </button>
              </div>
            )}

            {/* SHIPPING */}
            {step === "shipping" && (
              <div className="bg-white rounded-2xl p-6 shadow-sm">
                <h2 className="font-black text-gray-900 text-xl mb-6">Shipping</h2>

                {/* Delivery / collection method selector */}
                {showReceiveMethodSelector && (
                  <div className="mb-6">
                    <p className="font-bold text-gray-800 text-sm mb-3">Delivery or Collection</p>
                    <div className={`grid gap-3 ${receiveOptionCount >= 4 ? "grid-cols-2 lg:grid-cols-4" : receiveOptionCount === 3 ? "grid-cols-1 sm:grid-cols-3" : receiveOptionCount === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
                      {showHomeOption && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeliveryType("home");
                            setSelectedShippingMethodId(firstMethodIdForDeliveryType(shippingMethods, "home"));
                            setSelectedPudoLocker(null);
                            setShippingStepError(null);
                          }}
                          className={`py-3 px-4 rounded-xl border-2 text-sm font-medium transition-colors text-left ${deliveryType === "home" ? "border-pink-400 bg-pink-50 text-pink-900" : "border-gray-200 text-gray-600 hover:border-pink-200"}`}
                        >
                          <span className="block font-semibold">Home Delivery</span>
                          <span className="block text-xs mt-0.5 opacity-70">Delivered to your address</span>
                        </button>
                      )}
                      {showCollectionOption && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeliveryType("collection");
                            setSelectedShippingMethodId(firstMethodIdForDeliveryType(shippingMethods, "collection"));
                            setSelectedPudoLocker(null);
                            setShippingStepError(null);
                          }}
                          className={`py-3 px-4 rounded-xl border-2 text-sm font-medium transition-colors text-left ${deliveryType === "collection" ? "border-pink-400 bg-pink-50 text-pink-900" : "border-gray-200 text-gray-600 hover:border-pink-200"}`}
                        >
                          <span className="block font-semibold">Collection</span>
                          <span className="block text-xs mt-0.5 opacity-70">Collect from our location · no address needed</span>
                        </button>
                      )}
                      {showLockerOption && (
                        <button
                          type="button"
                          onClick={() => { setDeliveryType("pudo-locker"); setSelectedShippingMethodId(""); }}
                          className={`py-3 px-4 rounded-xl border-2 text-sm font-medium transition-colors text-left ${deliveryType === "pudo-locker" ? "border-pink-400 bg-pink-50 text-pink-900" : "border-gray-200 text-gray-600 hover:border-pink-200"}`}
                        >
                          <span className="block font-semibold">Delivery to Locker</span>
                          <span className="block text-xs mt-0.5 opacity-70">{formatRand(pudoShippingOptions!.locker!.price)} · collect nearby</span>
                        </button>
                      )}
                      {showDoorOption && (
                        <button
                          type="button"
                          onClick={() => { setDeliveryType("pudo-door"); setSelectedShippingMethodId(""); setSelectedPudoLocker(null); }}
                          className={`py-3 px-4 rounded-xl border-2 text-sm font-medium transition-colors text-left ${deliveryType === "pudo-door" ? "border-pink-400 bg-pink-50 text-pink-900" : "border-gray-200 text-gray-600 hover:border-pink-200"}`}
                        >
                          <span className="block font-semibold">Delivery to Door</span>
                          <span className="block text-xs mt-0.5 opacity-70">{formatRand(pudoShippingOptions!.door!.price)} · door-to-door</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* PUDO locker search & selection */}
                {deliveryType === "pudo-locker" && (
                  <div className="mb-6">
                    <p className="font-bold text-gray-800 text-sm mb-3">Select a PUDO Locker</p>
                    <div className="flex gap-2 mb-3">
                      <input
                        className="flex-1 px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-pink-400 text-gray-800 text-sm transition-colors"
                        placeholder="Search by area, city or locker name…"
                        value={pudoLockerSearch}
                        onChange={(e) => setPudoLockerSearch(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void searchPudoLockers(); } }}
                      />
                      <button
                        type="button"
                        onClick={() => void searchPudoLockers()}
                        disabled={pudoLockersLoading}
                        className="px-5 py-3 rounded-xl bg-gradient-to-r from-pink-500 to-orange-500 text-white text-sm font-bold disabled:opacity-60"
                      >
                        {pudoLockersLoading ? "…" : "Search"}
                      </button>
                    </div>

                    {pudoLockers.length > 0 && (
                      <div className="border border-gray-200 rounded-xl overflow-hidden max-h-52 overflow-y-auto mb-3">
                        {pudoLockers.map((locker) => (
                          <button
                            key={locker.lockerCode}
                            type="button"
                            onClick={() => { setSelectedPudoLocker(locker); setPudoLockers([]); setShippingStepError(null); }}
                            className="w-full text-left px-4 py-3 text-sm border-b border-gray-100 last:border-0 hover:bg-pink-50 transition-colors"
                          >
                            <p className="font-semibold text-gray-900">{locker.name}</p>
                            <p className="text-xs text-gray-500">{locker.address}, {locker.city}{locker.postalCode ? `, ${locker.postalCode}` : ""}</p>
                          </button>
                        ))}
                      </div>
                    )}

                    {selectedPudoLocker ? (
                      <div className="flex items-center justify-between bg-pink-50 border border-pink-200 rounded-xl px-4 py-3 text-sm">
                        <div>
                          <p className="font-bold text-pink-900">{selectedPudoLocker.name}</p>
                          <p className="text-xs text-pink-600">{selectedPudoLocker.address}, {selectedPudoLocker.city}</p>
                        </div>
                        <button type="button" onClick={() => setSelectedPudoLocker(null)} className="text-xs text-gray-400 hover:text-gray-700 ml-3">Change</button>
                      </div>
                    ) : (
                      <p className="text-xs text-amber-600 mt-1">Search above and select a locker to continue.</p>
                    )}
                  </div>
                )}

                {deliveryType === "collection" && selectedShippingMethod?.collectionAddress ? (
                  <div className="rounded-xl border border-pink-200 bg-pink-50 p-4 mb-6">
                    <p className="font-bold text-pink-900 text-sm">No delivery address needed</p>
                    <p className="text-sm text-pink-800 mt-1">Collect from {selectedShippingMethod.collectionAddress.line1}, {[selectedShippingMethod.collectionAddress.suburb, selectedShippingMethod.collectionAddress.city, selectedShippingMethod.collectionAddress.postalCode].filter(Boolean).join(", ")}.</p>
                  </div>
                ) : null}

                {/* Address form — only required for deliveries to an address */}
                {(deliveryType === "home" || deliveryType === "pudo-door") && (
                  <>
                    {savedAddresses.length > 0 ? (
                      <div className="mb-4 rounded-xl border border-gray-200 p-3 bg-gray-50">
                        <label className="text-sm font-semibold text-gray-700 block mb-1">Use a saved address</label>
                        <select
                          value={selectedAddressId}
                          onChange={(e) => applySavedAddress(e.target.value)}
                          className="w-full border rounded-lg px-3 py-2 text-sm"
                        >
                          {savedAddresses.map((address) => (
                            <option value={address.id} key={address.id}>
                              {(address.recipientName || "Address")} — {address.line1}, {address.city}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {[
                        { key: "unit", label: "Unit / Complex / Building", placeholder: "Unit 4, The Palms (optional)", full: true, required: false },
                        { key: "address", label: "Street Address", placeholder: "123 Main St", full: true, required: true },
                        { key: "suburb", label: "Suburb / Local Area", placeholder: "Claremont", full: true, required: true },
                        { key: "city", label: "City", placeholder: "Cape Town", required: true },
                        { key: "state", label: "Province", placeholder: "Western Cape", required: false },
                        { key: "zip", label: "Postal Code", placeholder: "8001", required: true },
                        { key: "country", label: "Country", placeholder: "South Africa", required: true },
                      ].map(field => (
                        <div key={field.key} className={field.full ? "sm:col-span-2" : ""}>
                          <label className="block text-sm font-bold text-gray-700 mb-1.5">
                            {field.label}{field.required && <span className="text-red-500 ml-0.5">*</span>}
                          </label>
                          <input
                            type="text"
                            value={(form as any)[field.key]}
                            onChange={e => update(field.key, e.target.value)}
                            placeholder={field.placeholder}
                            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-pink-400 text-gray-800 transition-colors"
                          />
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Manual delivery or collection method */}
                {(deliveryType === "home" || deliveryType === "collection") && (
                  <div className="mt-6">
                    <h3 className="font-bold text-gray-900 mb-3">{deliveryType === "collection" ? "Collection Method" : "Shipping Method"}</h3>
                    <div className="space-y-3">
                      {visibleManualMethods.map((opt) => (
                        <label key={opt.id} className="flex items-center justify-between p-4 border-2 border-gray-200 rounded-xl cursor-pointer hover:border-pink-300 transition-colors has-[:checked]:border-pink-400 has-[:checked]:bg-pink-50">
                          <div className="flex items-center gap-3">
                            <input
                              type="radio"
                              name="shipping"
                              checked={selectedShippingMethodId === opt.id}
                              onChange={() => {
                                setSelectedShippingMethodId(opt.id);
                                setShippingStepError(null);
                              }}
                              className="accent-pink-500"
                            />
                            <div>
                              <p className="font-bold text-gray-900 text-sm">{opt.name}</p>
                              <p className="text-gray-400 text-xs">{opt.description || (opt.type === "COLLECTION" ? "Collect from our location — no delivery address needed" : "Fixed-rate shipping")}</p>
                            </div>
                          </div>
                          <span className="font-bold text-gray-700">{Number(opt.price) === 0 ? "FREE" : formatRand(Number(opt.price))}</span>
                        </label>
                      ))}
                      {visibleManualMethods.length === 0 ? (
                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
                          <p className="text-sm font-semibold text-amber-800">No {deliveryType === "collection" ? "collection" : "shipping"} options available</p>
                          <p className="text-sm text-amber-700 mt-0.5">Please choose another option or contact us to complete your order.</p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )}

                <div className="flex gap-3 mt-6">
                  <button
                    onClick={() => setStep("contact")}
                    className="px-6 py-4 border-2 border-gray-200 rounded-full font-bold text-gray-700 hover:border-pink-300 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    onClick={() => {
                      if (deliveryType === "pudo-locker" && !selectedPudoLocker) {
                        setShippingStepError("Please select a PUDO locker to continue.");
                        return;
                      }
                      if (deliveryType === "home" || deliveryType === "pudo-door") {
                        if (!form.address.trim()) { setShippingStepError("Street address is required."); return; }
                        if (!form.suburb.trim()) { setShippingStepError("Suburb / local area is required."); return; }
                        if (!form.city.trim()) { setShippingStepError("City is required."); return; }
                        if (!form.zip.trim()) { setShippingStepError("Postal code is required."); return; }
                        if (!form.country.trim()) { setShippingStepError("Country is required."); return; }
                      }
                      if (!canProceedToPayment) {
                        setShippingStepError("Please select a shipping method to continue.");
                        return;
                      }
                      setShippingStepError(null);
                      trackAddShippingInfo(cartItems, deliveryType);
                      setStep("payment");
                    }}
                    className="flex-1 py-4 bg-gradient-to-r from-pink-500 to-orange-500 text-white rounded-full font-bold hover:opacity-90 transition-opacity"
                  >
                    Continue to Payment
                  </button>
                </div>
                {shippingStepError ? <p className="text-red-500 text-sm mt-3">{shippingStepError}</p> : null}
              </div>
            )}

            {/* PAYMENT */}
            {step === "payment" && (
              <form onSubmit={handlePlaceOrder} className="bg-white rounded-2xl p-6 shadow-sm">
                <h2 className="font-black text-gray-900 text-xl mb-2">Payment Method</h2>
                <p className="text-gray-400 text-sm mb-6 flex items-center gap-1.5">
                  <Lock size={13} /> You will be redirected to your selected secure payment gateway.
                </p>
                {gatewayOptions.length > 1 ? (
                  <div className="mb-4 space-y-2">
                    {gatewayOptions.map((gateway) => (
                      <label key={gateway.id} className="flex items-center gap-2 text-sm">
                        <input type="radio" name="payment-gateway" checked={selectedGateway === gateway.id} onChange={() => setSelectedGateway(gateway.id)} />
                        {gateway.label}
                      </label>
                    ))}
                  </div>
                ) : null}

                <div className="rounded-xl border border-pink-100 bg-pink-50 p-4 text-sm text-gray-700">
                  We do not collect raw card details on this site. After you click pay, you will be redirected to complete payment.
                </div>

                <div className="flex gap-3 mt-6">
                  <button
                    type="button"
                    onClick={() => setStep("shipping")}
                    className="px-6 py-4 border-2 border-gray-200 rounded-full font-bold text-gray-700 hover:border-pink-300 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !canProceedToPayment}
                    className="flex-1 py-4 bg-gradient-to-r from-pink-500 via-red-500 to-orange-500 text-white rounded-full font-black hover:opacity-90 transition-opacity flex items-center justify-center gap-2 shadow-lg shadow-pink-200 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <Lock size={16} />
                    {submitting ? "Redirecting..." : `Pay with ${(gatewayOptions.find((g) => g.id === selectedGateway)?.label || "Gateway")} · ${formatRand(total)}`}
                  </button>
                </div>
                {!isPudoDelivery && shippingSelectionRequired && !selectedShippingMethodId ? <p className="text-red-500 text-sm mt-3">Please select a shipping method to continue.</p> : null}
                {checkoutError ? <p className="text-red-500 text-sm mt-3">{checkoutError}</p> : null}
              </form>
            )}

          </div>

          {/* Order Summary */}
          <div className="lg:col-span-1">
            <div className="bg-white rounded-2xl p-6 shadow-sm sticky top-28">
              <h3 className="font-black text-gray-900 mb-5">Order Summary</h3>
              <div className="flex flex-col gap-3 mb-5">
                {cartItems.map(({ product, quantity }) => (
                  <div key={product.id} className="flex items-center gap-3">
                    <div className="relative shrink-0">
                      <div className="w-14 h-14 rounded-xl overflow-hidden" style={{ backgroundColor: product.bgColor }}>
                        <img src={product.image} alt={product.name} className="w-full h-full object-cover" />
                      </div>
                      <span className="absolute -top-2 -right-2 w-5 h-5 bg-pink-500 text-white text-xs rounded-full flex items-center justify-center font-bold">{quantity}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 text-sm truncate">{product.name}</p>
                      <p className="text-gray-400 text-xs">{product.size}</p>
                    </div>
                    <span className="font-bold text-gray-900 text-sm shrink-0">{formatRand(product.price * quantity)}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={handlePromo} className="border-t border-gray-100 pt-4 mb-4">
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Promo code</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      value={promoCode}
                      onChange={(e) => { setPromoCode(e.target.value); setPromoError(""); }}
                      placeholder="Enter code"
                      className="w-full pl-9 pr-4 py-2.5 border rounded-full text-sm focus:outline-none focus:border-pink-400 border-gray-200"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={promoApplying || !promoCode.trim()}
                    className="px-4 py-2.5 bg-gray-900 text-white rounded-full text-sm font-bold hover:bg-gray-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {promoApplying ? "…" : appliedPromoCode ? "Update" : "Apply"}
                  </button>
                </div>
                {promoError ? <p className="text-red-500 text-xs mt-2">{promoError}</p> : null}
                {appliedPromoCode ? (
                  <div className="flex items-center justify-between text-green-600 text-xs mt-2">
                    <span>✓ {appliedPromoCode} applied</span>
                    <button type="button" onClick={removePromo} className="text-gray-400 hover:text-gray-700">Remove</button>
                  </div>
                ) : null}
              </form>
              <div className="border-t border-gray-100 pt-4 flex flex-col gap-2 text-sm">
                <div className="flex justify-between text-gray-500">
                  <span>Subtotal</span><span>{formatRand(Number(quote?.subtotalAmount ?? cartTotal))}</span>
                </div>
                {discountForDisplay > 0 ? (
                  <div className="flex justify-between text-green-600 font-medium">
                    <span>Discount</span><span>-{formatRand(discountForDisplay)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between text-gray-500">
                  <span>Shipping</span>
                  <span>{summaryShippingDisplay === "FREE" ? <span className="text-green-500 font-medium">FREE</span> : summaryShippingDisplay}</span>
                </div>
                {quote?.freeShippingEnabled && (quote.freeShippingRemaining ?? 0) > 0 ? (
                  <div className="flex justify-between text-gray-500">
                    <span>Free shipping in</span><span>{formatRand(Number(quote.freeShippingRemaining))}</span>
                  </div>
                ) : null}
              </div>
              <div className="flex justify-between items-center mt-4 pt-4 border-t border-gray-100">
                <span className="font-black text-gray-900">Total</span>
                <span className="font-black text-xl text-pink-500">{formatRand(total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
