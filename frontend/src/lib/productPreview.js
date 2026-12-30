function getPreviewSource(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase();
    let videoId = "";
    if (host === "youtu.be") videoId = url.pathname.slice(1);
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
      videoId = url.searchParams.get("v") || url.pathname.match(/^\/embed\/([^/]+)/)?.[1] || "";
    }
    if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return { type: "youtube", src: `https://www.youtube-nocookie.com/embed/${videoId}` };
    }
    if (url.protocol === "https:") return { type: "video", src: url.href };
  } catch {
    return null;
  }
  return null;
}
export { getPreviewSource };
