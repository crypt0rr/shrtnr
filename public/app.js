// The Copy buttons, and small helps with forms and the Back button. Everything else works without JavaScript.
// The page loads this before the buttons, so that not even a very quick click is lost.

let sent = -Infinity;

// Pressing Enter or a button again would otherwise make a second link while the first answer is on its way.
document.addEventListener("submit", (event) => {
  if (!(event.target instanceof HTMLFormElement) || event.target.method !== "post") return;
  if (event.timeStamp - sent < 10_000) event.preventDefault();
  else sent = event.timeStamp;
});

// Chrome can keep a whole page for its Back button. What that shows may have changed since.
addEventListener("pageshow", ({ persisted }) => {
  if (persisted) location.reload();
});

// The browser refuses a half-typed date, but can't say so while the section that contains it is closed.
document.addEventListener("invalid", ({ target }) => {
  if (target instanceof Element) target.closest("details")?.setAttribute("open", "");
}, true);

/** Takes back what the last click changed, so only the link that was copied last says "Copied". */
let reset = () => {};

document.addEventListener("click", async ({ target }) => {
  const button = target instanceof Element ? target.closest(".copy") : null;
  const link = button?.previousElementSibling;
  const note = button?.nextElementSibling;
  const label = button?.firstChild;
  if (!(link instanceof HTMLAnchorElement) || !note || !label) return;

  reset();
  reset = () => {
    label.textContent = "Copy";
    note.textContent = "";
  };
  try {
    await navigator.clipboard.writeText(link.href);
    label.textContent = "Copied";
    note.textContent = "Copied"; // for screen readers
    note.className = "unseen";
  } catch {
    getSelection()?.selectAllChildren(link);
    note.textContent = "Press Ctrl+C or Cmd+C to copy the selected link.";
    note.className = "hint";
  }
});
