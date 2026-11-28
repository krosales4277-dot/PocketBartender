// Register the service worker (MDN: register with a scope relative to the origin).
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js", { scope: "/" });
}
document.getElementById("status").textContent = "Ready";
