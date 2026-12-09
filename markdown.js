/**
 * Self-contained, XSS-safe Markdown-to-HTML renderer for the UPR chat UI.
 * Supports headings, emphasis, strikethrough, inline code, fenced code blocks,
 * blockquotes, nested lists, task lists, GFM tables with alignment, links, and hrs.
 */
(function (global) {
  "use strict";

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeUrl(rawUrl) {
    const url = rawUrl.trim();
    if (
      /^https?:\/\//i.test(url) ||
      /^mailto:/i.test(url) ||
      url.startsWith("#") ||
      (url.startsWith("/") && !url.startsWith("//"))
    ) {
      return url;
    }
    return null;
  }

  function renderInline(text) {
    const codeTokens = [];
    // Protect inline code spans before parsing bold/italic/links
    let working = text.replace(/`([^`\n]+)`/g, function (_, code) {
      const idx = codeTokens.length;
      codeTokens.push('<code class="md-inline-code">' + escapeHtml(code) + "</code>");
      return "\u0000CODE" + idx + "\u0000";
    });

    working = escapeHtml(working);

    // Links: [label](url)
    working = working.replace(/\[([^\]]+)\]\(([^)\s]+(?:\s+"[^"]*")?)\)/g, function (_, label, target) {
      const cleanHref = target.replace(/\s+"[^"]*"$/, "");
      const safeHref = sanitizeUrl(cleanHref);
      if (!safeHref) return label;
      return (
        '<a href="' +
        escapeHtml(safeHref) +
        '" target="_blank" rel="noopener noreferrer">' +
        label +
        "</a>"
      );
    });

    // Bold + Italic
    working = working.replace(/\*\*\*([^\n*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
    // Bold
    working = working.replace(/\*\*([^\n*]+)\*\*/g, "<strong>$1</strong>");
    working = working.replace(/__([^\n_]+)__/g, "<strong>$1</strong>");
    // Italic
    working = working.replace(/(^|[^\*])\*([^\n*]+)\*(?!\*)/g, "$1<em>$2</em>");
    working = working.replace(/(^|[^A-Za-z0-9_])_([^\n_]+)_(?=[^A-Za-z0-9_]|$)/g, "$1<em>$2</em>");
    // Strikethrough
    working = working.replace(/~~([^\n~]+)~~/g, "<del>$1</del>");

    // Restore inline code tokens
    working = working.replace(/\u0000CODE(\d+)\u0000/g, function (_, idx) {
      return codeTokens[Number(idx)] || "";
    });

    return working;
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
    if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
    const cells = [];
    let current = "";
    for (let i = 0; i < trimmed.length; i += 1) {
      if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
        current += "|";
        i += 1;
      } else if (trimmed[i] === "|") {
        cells.push(current.trim());
        current = "";
      } else {
        current += trimmed[i];
      }
    }
    cells.push(current.trim());
    return cells;
  }

  function parseTableAlignment(separatorLine) {
    const cells = splitTableRow(separatorLine);
    if (!cells.length) return null;
    const alignments = [];
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i];
      if (!/^:?-{3,}:?$/.test(cell)) return null;
      if (cell.startsWith(":") && cell.endsWith(":")) alignments.push("center");
      else if (cell.endsWith(":")) alignments.push("right");
      else alignments.push("left");
    }
    return alignments;
  }

  function isListLine(line) {
    return /^(\s*)([-*+]|\d+\.)\s+(.*)$/.test(line);
  }

  function parseList(lines, startIndex) {
    const firstMatch = lines[startIndex].match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    const baseIndent = firstMatch[1].length;
    const isOrdered = /\d+\./.test(firstMatch[2]);
    const tag = isOrdered ? "ol" : "ul";
    const items = [];
    let i = startIndex;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        if (i + 1 < lines.length && isListLine(lines[i + 1])) {
          const nextIndent = lines[i + 1].match(/^(\s*)/)[1].length;
          if (nextIndent >= baseIndent) {
            i += 1;
            continue;
          }
        }
        break;
      }

      const match = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
      if (!match) break;

      const indent = match[1].length;
      const ordered = /\d+\./.test(match[2]);
      if (indent < baseIndent) break;

      if (indent > baseIndent) {
        if (items.length === 0) break;
        const nested = parseList(lines, i);
        items[items.length - 1] += nested.html;
        i = nested.nextIndex;
        continue;
      }

      if (ordered !== isOrdered) break;

      let itemText = match[3];
      const taskMatch = itemText.match(/^\[( |x|X)\]\s+(.*)$/);
      if (taskMatch) {
        const checked = taskMatch[1].toLowerCase() === "x" ? " checked" : "";
        itemText =
          '<input type="checkbox" disabled' +
          checked +
          ' style="margin-right:6px;vertical-align:middle;" />' +
          renderInline(taskMatch[2]);
      } else {
        itemText = renderInline(itemText);
      }

      items.push(itemText);
      i += 1;
    }

    const html = "<" + tag + ">" + items.map((item) => "<li>" + item + "</li>").join("") + "</" + tag + ">";
    return { html: html, nextIndex: i };
  }

  function renderMarkdown(markdownText) {
    const source = String(markdownText || "").replace(/\r\n?/g, "\n");
    const codeBlocks = [];

    // Extract fenced code blocks first so internal markdown syntax is preserved verbatim
    const withPlaceholders = source.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, function (_, lang, code) {
      const idx = codeBlocks.length;
      const label = escapeHtml(lang || "code");
      const trimmedCode = code.replace(/\n$/, "");
      codeBlocks.push(
        '<div class="md-code-block">' +
          '<div class="md-code-header">' +
            "<span>" + label + "</span>" +
            '<button type="button" class="md-code-copy">Copy</button>' +
          "</div>" +
          "<pre><code>" + escapeHtml(trimmedCode) + "</code></pre>" +
        "</div>"
      );
      return "\n\u0000BLOCK" + idx + "\u0000\n";
    });

    const lines = withPlaceholders.split("\n");
    const htmlParts = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      const blockMatch = trimmed.match(/^\u0000BLOCK(\d+)\u0000$/);
      if (blockMatch) {
        htmlParts.push(codeBlocks[Number(blockMatch[1])] || "");
        i += 1;
        continue;
      }

      // Horizontal rule
      if (/^([-*_])(\s*\1){2,}$/.test(trimmed)) {
        htmlParts.push("<hr />");
        i += 1;
        continue;
      }

      // Headings
      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        htmlParts.push("<h" + level + ">" + renderInline(headingMatch[2].trim()) + "</h" + level + ">");
        i += 1;
        continue;
      }

      // GFM Table
      if (
        trimmed.includes("|") &&
        i + 1 < lines.length &&
        lines[i + 1].trim().includes("-")
      ) {
        const alignments = parseTableAlignment(lines[i + 1]);
        const headers = splitTableRow(line);
        if (alignments && headers.length === alignments.length) {
          let tableHtml = '<div class="md-table-wrap"><table><thead><tr>';
          headers.forEach(function (header, idx) {
            tableHtml += '<th style="text-align:' + alignments[idx] + '">' + renderInline(header) + "</th>";
          });
          tableHtml += "</tr></thead><tbody>";
          i += 2;
          while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
            const rowCells = splitTableRow(lines[i]);
            tableHtml += "<tr>";
            for (let c = 0; c < alignments.length; c += 1) {
              tableHtml +=
                '<td style="text-align:' +
                alignments[c] +
                '">' +
                renderInline(rowCells[c] || "") +
                "</td>";
            }
            tableHtml += "</tr>";
            i += 1;
          }
          tableHtml += "</tbody></table></div>";
          htmlParts.push(tableHtml);
          continue;
        }
      }

      // Blockquote
      if (/^>\s?/.test(trimmed)) {
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i += 1;
        }
        htmlParts.push("<blockquote>" + renderMarkdown(quoteLines.join("\n")) + "</blockquote>");
        continue;
      }

      // List
      if (isListLine(line)) {
        const parsedList = parseList(lines, i);
        htmlParts.push(parsedList.html);
        i = parsedList.nextIndex;
        continue;
      }

      // Paragraph (accumulate consecutive plain lines)
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\u0000BLOCK\d+\u0000$/.test(lines[i].trim()) &&
        !/^(#{1,6})\s+/.test(lines[i]) &&
        !/^([-*_])(\s*\1){2,}$/.test(lines[i].trim()) &&
        !/^>\s?/.test(lines[i].trim()) &&
        !isListLine(lines[i])
      ) {
        if (
          lines[i].includes("|") &&
          i + 1 < lines.length &&
          parseTableAlignment(lines[i + 1])
        ) {
          break;
        }
        paraLines.push(lines[i].trim());
        i += 1;
      }
      if (paraLines.length) {
        htmlParts.push("<p>" + renderInline(paraLines.join(" ")) + "</p>");
      }
    }

    return htmlParts.join("");
  }

  global.UPRMarkdown = {
    render: renderMarkdown,
  };
})(window);
