import { useState } from "react";
import { getStaticUrl } from "../api/api";
import "./PaymentProduct.css";

function ProductThumbnail({ image, name, onPreview }) {
  const [failed, setFailed] = useState(false);
  const canShowImage = image && !failed;
  if (canShowImage) {
    const thumbnail = <img alt={name} loading="lazy" decoding="async" src={getStaticUrl(image, { w: 160 })} onError={() => setFailed(true)} />;
    return onPreview ? (
      <button className="payment-product-thumb is-previewable" type="button" aria-label={`View image of ${name}`} onClick={() => onPreview({ src: getStaticUrl(image, { w: 1400 }), alt: name })}>{thumbnail}</button>
    ) : <span className="payment-product-thumb">{thumbnail}</span>;
  }
  return <span className="payment-product-thumb" aria-label="No product image available"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9zM3.5 7.5 12 12l8.5-4.5M12 12v9M8 5l8.5 4.5" /></svg></span>;
}

export default function PaymentProduct({ order, description, onPreview }) {
  const itemNames = Array.isArray(order?.items)
    ? order.items.map((item) => item?.product_name || item?.name || item?.sku).filter(Boolean)
    : [];
  const name = order?.product_name || order?.item_description || itemNames.join(", ") || "Product not specified";
  const image = order?.image_url || order?.product_image_url || order?.items?.[0]?.image_url || order?.items?.[0]?.product_image_url;
  const address = order?.shipping_address || order?.recipient_address || order?.address;
  const addressText = typeof address === "string"
    ? address
    : [address?.street, address?.line1, address?.line2, address?.city, address?.state, address?.postal_code, address?.country_name || address?.country]
        .filter(Boolean).join(" ");
  const addressCountry = typeof address === "object" && address
    ? address.country_name || address.country || ""
    : "";
  const destinationValue = String(
    order?.destination_country || order?.shipping_country || order?.recipient_country || order?.country || addressCountry || ""
  ).trim();
  // Some legacy records put the complete delivery address in a country field.
  // Keep a genuine country name as-is; otherwise show only the final three address words.
  const looksLikeAddress = /delivery address/i.test(destinationValue) || destinationValue.split(/\s+/).length > 3 || /\d/.test(destinationValue);
  const country = destinationValue && !looksLikeAddress
    ? destinationValue
    : addressText.split(/\s+/).filter(Boolean).slice(-3).join(" ");

  return <div className="payment-product">
    <ProductThumbnail key={image || "no-image"} image={image} name={name} onPreview={onPreview} />
    <div className="payment-product-copy">
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, minWidth: 0 }}>
        <strong className="payment-product-name" title={name}>{name}</strong>
        {country && (
          <span
            className="payment-product-country"
            aria-label={`Destination country: ${country}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              flex: "0 0 auto",
              border: "1px solid #bfdbfe",
              borderRadius: 999,
              padding: "2px 8px",
              background: "#eff6ff",
              color: "#1d4ed8",
              fontSize: 10,
              fontWeight: 800,
              lineHeight: 1.5,
              whiteSpace: "nowrap",
            }}
          >
            {country}
          </span>
        )}
      </div>
      {description && <small className="payment-product-meta">{description}</small>}
    </div>
  </div>;
}
