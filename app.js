(function () {
  "use strict";

  const chatbotRoot = document.getElementById("chatbotRoot");
  const chatWindow = document.getElementById("chatWindow");
  const chatFab = document.getElementById("chatFab");
  const chatCloseBtn = document.getElementById("chatCloseBtn");
  const chatClearBtn = document.getElementById("chatClearBtn");
  const chatExpandBtn = document.getElementById("chatExpandBtn");
  const headerChatTrigger = document.getElementById("headerChatTrigger");
  const heroChatTrigger = document.getElementById("heroChatTrigger");
  const chatMessages = document.getElementById("chatMessages");
  const chatPrompts = document.getElementById("chatPrompts");
  const chatForm = document.getElementById("chatForm");
  const chatInput = document.getElementById("chatInput");
  const chatSendBtn = document.getElementById("chatSendBtn");

  const WELCOME_MARKDOWN = [
    "### Assalam-o-Alaikum! Welcome to UPR Assistant",
    "I can help you explore **University of Poonch Rawalakot** — its 7 faculties, 3 campuses, and admission pathways.",
    "",
    "Try asking a question below or type your own!"
  ].join("\n");

  let conversation = [];
  let isBusy = false;

  function setChatOpen(open) {
    chatbotRoot.classList.toggle("is-open", open);
    chatFab.setAttribute("aria-expanded", String(open));
    chatWindow.setAttribute("aria-hidden", String(!open));
    if (open) {
      setTimeout(() => chatInput.focus(), 160);
    }
  }

  function autoResizeInput() {
    chatInput.style.height = "auto";
    chatInput.style.height = Math.min(chatInput.scrollHeight, 110) + "px";
  }

  function scrollToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function appendMessage(role, content, isError) {
    const row = document.createElement("div");
    row.className = "message-row " + role + (isError ? " error" : "");

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    if (role === "assistant") {
      const mdWrap = document.createElement("div");
      mdWrap.className = "chat-markdown";
      mdWrap.innerHTML = window.UPRMarkdown.render(content);
      bubble.appendChild(mdWrap);
    } else {
      bubble.textContent = content;
    }

    row.appendChild(bubble);

    if (role === "assistant" && !isError) {
      const meta = document.createElement("div");
      meta.className = "message-meta";

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "msg-copy-btn";
      copyBtn.textContent = "Copy response";
      copyBtn.addEventListener("click", function () {
        copyText(content, copyBtn, "Copy response");
      });

      meta.appendChild(copyBtn);
      row.appendChild(meta);
    }

    chatMessages.appendChild(row);
    scrollToBottom();
    return row;
  }

  function appendTypingIndicator() {
    const row = document.createElement("div");
    row.className = "message-row assistant";
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.innerHTML =
      '<div class="typing-dots" aria-label="Assistant is typing"><span></span><span></span><span></span></div>';
    row.appendChild(bubble);
    chatMessages.appendChild(row);
    scrollToBottom();
    return row;
  }

  function copyText(text, button, defaultLabel) {
    navigator.clipboard.writeText(text).then(function () {
      button.textContent = "Copied!";
      setTimeout(function () {
        button.textContent = defaultLabel;
      }, 1400);
    });
  }

  function resetConversation() {
    conversation = [];
    chatMessages.innerHTML = "";
    appendMessage("assistant", WELCOME_MARKDOWN, false);
    chatPrompts.classList.remove("is-hidden");
  }

  async function sendPrompt(text) {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;

    isBusy = true;
    chatSendBtn.disabled = true;
    chatInput.value = "";
    autoResizeInput();
    chatPrompts.classList.add("is-hidden");

    appendMessage("user", trimmed, false);
    conversation.push({ role: "user", content: trimmed });

    const typingRow = appendTypingIndicator();

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: conversation }),
      });

      const data = await response.json();
      typingRow.remove();

      if (!response.ok) {
        throw new Error(data.error || "Unable to reach the assistant.");
      }

      conversation.push({ role: "assistant", content: data.reply });
      appendMessage("assistant", data.reply, false);
    } catch (err) {
      typingRow.remove();
      appendMessage(
        "assistant",
        "**Connection Error:** " + (err.message || "Request failed. Make sure `server.py` is running."),
        true
      );
    } finally {
      isBusy = false;
      chatSendBtn.disabled = false;
      chatInput.focus();
    }
  }

  // Event bindings
  chatFab.addEventListener("click", function () {
    const currentlyOpen = chatbotRoot.classList.contains("is-open");
    setChatOpen(!currentlyOpen);
  });

  chatCloseBtn.addEventListener("click", function () {
    setChatOpen(false);
  });

  headerChatTrigger.addEventListener("click", function () {
    setChatOpen(true);
  });

  heroChatTrigger.addEventListener("click", function () {
    setChatOpen(true);
  });

  chatExpandBtn.addEventListener("click", function () {
    chatbotRoot.classList.toggle("is-expanded");
  });

  chatClearBtn.addEventListener("click", function () {
    if (!isBusy) {
      resetConversation();
    }
  });

  chatPrompts.addEventListener("click", function (event) {
    const chip = event.target.closest(".prompt-chip");
    if (!chip) return;
    sendPrompt(chip.getAttribute("data-prompt") || "");
  });

  chatMessages.addEventListener("click", function (event) {
    const btn = event.target.closest(".md-code-copy");
    if (!btn) return;
    const block = btn.closest(".md-code-block");
    const codeEl = block && block.querySelector("pre code");
    if (codeEl) {
      copyText(codeEl.textContent || "", btn, "Copy");
    }
  });

  chatInput.addEventListener("input", autoResizeInput);

  chatInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendPrompt(chatInput.value);
    }
  });

  chatForm.addEventListener("submit", function (event) {
    event.preventDefault();
    sendPrompt(chatInput.value);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && chatbotRoot.classList.contains("is-open")) {
      setChatOpen(false);
    }
  });

  resetConversation();
})();
