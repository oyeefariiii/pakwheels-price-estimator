const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");

function parseApiError(data, fallbackStatus) {
  if (!data) {
    return `Request failed with status ${fallbackStatus}.`;
  }
  if (typeof data.detail === "string") {
    return data.detail;
  }
  if (Array.isArray(data.detail) && data.detail.length > 0) {
    return data.detail
      .map((item) => {
        const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : "input";
        return `${field}: ${item.msg}`;
      })
      .join(" ");
  }
  return `Request failed with status ${fallbackStatus}.`;
}

async function requestJson(path, options = {}, onSlow = null) {
  let slowTimer = null;
  if (onSlow) {
    slowTimer = setTimeout(() => onSlow(true), 2500);
  }

  try {
    const response = await fetch(`${API_BASE}${path}`, options);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(parseApiError(data, response.status));
    }
    return data;
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error("Could not reach the estimation server. Please check your connection or try again.");
    }
    throw err;
  } finally {
    if (slowTimer) clearTimeout(slowTimer);
    if (onSlow) onSlow(false);
  }
}

export function fetchOptions(onSlow) {
  return requestJson("/options", {}, onSlow);
}

export function fetchInsights(onSlow) {
  return requestJson("/insights", {}, onSlow);
}

export function predictPrice(payload, onSlow) {
  return requestJson(
    "/predict",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    onSlow
  );
}

export function formatPkr(value) {
  return `PKR ${Math.round(value).toLocaleString("en-PK")}`;
}

export function formatShortPkr(value) {
  if (value >= 10_000_000) {
    return `${(value / 10_000_000).toFixed(2)} Crore PKR`;
  }
  return `${(value / 100_000).toFixed(1)} Lakh PKR`;
}
