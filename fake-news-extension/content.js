chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getArticle") {
    const title = document.title || "";
    const url = window.location.href || "";
    const selectedText = (window.getSelection && window.getSelection().toString().trim()) || "";

    const articleNode = document.querySelector("article");
    let text = articleNode ? articleNode.innerText : "";

    if (!text) {
      const paragraphs = document.querySelectorAll("p");
      text = "";
      paragraphs.forEach((p) => {
        text += p.innerText + " ";
      });
    }

    text = text.replace(/\s+/g, " ").trim().substring(0, 15000);

    sendResponse({
      title,
      text,
      url,
      selectedText
    });
  }
});
