import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FiCheckCircle as CheckCircle,
  FiDownload as Download,
} from "react-icons/fi";
import { apiBaseUrl } from "../../lib/api.js";
import { money, formatDate } from "../../lib/format.js";
import { Alert } from "../Alert.jsx";
import { ProductArtwork } from "../ProductArtwork.jsx";
import { PurchaseStatus } from "./PurchaseStatus.jsx";

export function PurchaseItem({ purchase, token, onDownloadSuccess }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const product = purchase.product || {};
  const purchaseId = purchase.id || purchase._id;
  const canDownload = purchase.status === "verified" && purchase.downloadCount < purchase.downloadLimit;

  const download = async () => {
    if (!canDownload || downloading) return;
    setDownloading(true);
    setError("");
    try {
      const response = await fetch(`${apiBaseUrl}/purchases/${encodeURIComponent(purchaseId)}/download`, {
        headers: { Accept: "application/json, application/octet-stream", Authorization: `Bearer ${token}` },
      });
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const payload = await response.json();
        if (!response.ok || payload?.success === false) {
          throw new Error(payload?.message || "The download could not be started.");
        }
        if (!payload?.data?.downloadUrl) throw new Error("The download service did not return a file link.");
        onDownloadSuccess?.();
        window.location.assign(payload.data.downloadUrl);
        return;
      }
      if (!response.ok) {
        throw new Error("The download could not be started. Please try again.");
      }
      const file = await response.blob();
      const objectUrl = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `${(product.title || "profitlink-product").replace(/[\\/:*?"<>|]/g, "-")}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      onDownloadSuccess?.();
    } catch (requestError) {
      setError(requestError.message || "The download could not be started.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <article className="purchase-row">
      <div className="purchase-art"><ProductArtwork product={product} /></div>
      <div className="purchase-info">
        <div className="purchase-title-line"><Link to={product._id ? `/products/${product._id}` : "/customer/purchases"}>{product.title || "Digital product"}</Link><PurchaseStatus status={purchase.status} /></div>
        <p>{money(purchase.amount, purchase.currency)} <span>·</span> Purchased {formatDate(purchase.createdAt)}</p>
        {purchase.status === "verified" && purchase.verifiedAt && <small className="purchase-verified"><CheckCircle size={13} /> Payment confirmed {formatDate(purchase.verifiedAt)}</small>}
        <div className="purchase-download-meter"><span>Downloads: {purchase.downloadCount ?? 0} / {purchase.downloadLimit ?? 0}</span><span className="download-meter-track"><i style={{ width: `${purchase.downloadLimit ? Math.min(100, (purchase.downloadCount / purchase.downloadLimit) * 100) : 0}%` }} /></span></div>
        {error && <Alert>{error}</Alert>}
      </div>
      <button className="button button-small button-outline purchase-download-button" type="button" disabled={!canDownload || downloading} onClick={download} title={!canDownload && purchase.status === "verified" ? "Download limit reached" : undefined}>
        {downloading ? <><span className="button-spinner" /> Downloading</> : <><Download size={15} />{canDownload ? "Download" : purchase.status === "verified" ? "Limit reached" : "Unavailable"}</>}
      </button>
    </article>
  );
}
