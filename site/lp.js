for (const box of document.querySelectorAll(".code")) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "コピー";
  button.setAttribute("aria-live", "polite");
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(box.querySelector("code").textContent);
      button.textContent = "コピー済み";
    } catch {
      button.textContent = "失敗";
    }
    setTimeout(() => (button.textContent = "コピー"), 2000);
  };
  box.append(button);
}
