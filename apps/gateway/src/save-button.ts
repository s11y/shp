// For each <form data-save>: its button is off while the form holds what it was drawn with. Without JS it stays on.
export const saveScript = `
document.querySelectorAll("form[data-save]").forEach(function (form) {
  var read = function (f) { return JSON.stringify(Array.from(new FormData(f))); };
  var drawn = form.cloneNode(true);
  drawn.reset();
  var stored = read(drawn);
  var button = form.querySelector('[type="submit"]');
  var check = function () { button.disabled = read(form) === stored; };
  form.addEventListener("input", check);
  // The browser puts back what was typed when the operator returns to the page.
  window.addEventListener("pageshow", check);
  check();
});
`;
