const form = document.querySelector("form");
const button = form.querySelector("button");
const result = form.querySelector(".result");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  result.textContent = "送信しています…";
  try {
    const response = await fetch(form.action, { method: "POST", body: new FormData(form) });
    result.textContent = await response.text();
    // What was typed stays there when it was not sent.
    if (response.ok) form.reset();
  } catch {
    result.textContent = "送信できませんでした。通信の状態を確かめて、もう一度お試しください。";
  }
  button.disabled = false;
});
