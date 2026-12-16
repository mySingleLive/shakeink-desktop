const { chromium } = require("playwright");
const path = require("path");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1240, height: 1000 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("file://" + path.resolve(__dirname, "index.html"));

  // 操作行显隐
  const firstAfter = page.locator(".col.after .msg").first();
  const hiddenOpacity = await firstAfter.locator(".meta").evaluate((el) => getComputedStyle(el).opacity);
  await firstAfter.hover();
  await page.waitForTimeout(200);
  const hoverOpacity = await firstAfter.locator(".meta").evaluate((el) => getComputedStyle(el).opacity);

  for (const theme of ["ink", "paper"]) {
    await page.click('[data-theme="' + theme + '"]');
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.resolve(__dirname, "preview-" + theme + ".png"), fullPage: true });
  }

  // 悬停态特写（玄墨）
  await page.click('[data-theme="ink"]');
  await page.locator("#demo .msg").nth(1).hover();
  await page.waitForTimeout(200);
  await page.locator("section.case").nth(2).screenshot({ path: path.resolve(__dirname, "preview-hover-ink.png") });
  await page.locator("section.case").nth(3).screenshot({ path: path.resolve(__dirname, "preview-variants-ink.png") });
  await page.locator("section.case").nth(1).screenshot({ path: path.resolve(__dirname, "preview-states-ink.png") });

  // 复制反馈
  const copyBtn = page.locator("#demo .msg").nth(1).locator('[data-act="copy"]');
  await copyBtn.click();
  await page.waitForTimeout(150);
  const copyOk = await copyBtn.evaluate((el) => el.classList.contains("ok"));

  // 撤回演示
  const before = await page.locator("#demo > *").count();
  await page.locator("#demo .msg").nth(1).locator('[data-act="withdraw"]').click();
  await page.waitForTimeout(250);
  const after = await page.locator("#demo > *").count();
  const composerText = (await page.locator("#ph").innerText()).trim();
  const toastText = (await page.locator("#toast").innerText()).trim();
  await page.locator("section.case").nth(2).screenshot({ path: path.resolve(__dirname, "preview-withdraw-ink.png") });

  // 编辑演示：只有最后一条用户消息有编辑按钮
  const editButtons = await page.locator('#editdemo .msg[data-role="user"] [data-act="edit"]').count();
  const lastMsg = page.locator('#editdemo .msg[data-role="user"]').last();
  const originalText = (await lastMsg.locator(".bubble").innerText()).trim();

  await lastMsg.locator('[data-act="edit"]').click();
  await page.waitForTimeout(150);
  const editorText = (await lastMsg.locator(".editor").innerText()).trim();
  const metaDisplay = await lastMsg.locator(".meta").evaluate((el) => getComputedStyle(el).display);
  const hasButtons = {
    cancel: await lastMsg.locator('[data-act="edit-cancel"]').count(),
    send: await lastMsg.locator('[data-act="edit-send"]').count(),
  };
  await page.locator("section.case").nth(4).screenshot({ path: path.resolve(__dirname, "preview-edit-ink.png") });

  // 编辑态右键菜单：选中文字后真实右键
  await page.evaluate(() => {
    const ed = document.querySelector("#editdemo .editor");
    const node = ed.firstChild;
    const r = document.createRange();
    r.setStart(node, 0);
    r.setEnd(node, Math.min(8, node.textContent.length));
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
  });
  const editorBox = await lastMsg.locator(".editor").boundingBox();
  await page.mouse.click(editorBox.x + 40, editorBox.y + 14, { button: "right" });
  await page.waitForTimeout(200);
  const menuInfo = {
    open: await page.locator('.ui-menu[data-text-context-menu="true"]').count(),
    items: await page.locator('.ui-menu [role="menuitem"]').allInnerTexts(),
    separators: await page.locator('.ui-menu [role="separator"]').count(),
    disabled: await page.locator('.ui-menu [role="menuitem"][data-disabled]').count(),
    selectedTextKept: (await lastMsg.locator(".editor").evaluate((el) => getSelection().toString())).length,
  };
  await page.locator("section.case").nth(4).screenshot({ path: path.resolve(__dirname, "preview-edit-menu-ink.png") });

  // 点击外部关闭
  await page.mouse.click(6, 6);
  await page.waitForTimeout(150);
  menuInfo.closedByOutsideClick = (await page.locator('.ui-menu[data-text-context-menu="true"]').count()) === 0;

  // 原生菜单被拦截：编辑框内的 contextmenu 事件 defaultPrevented
  menuInfo.nativePrevented = await page.evaluate(() => {
    const ed = document.querySelector("#editdemo .editor");
    let seen = null;
    const probe = (ev) => { seen = ev.defaultPrevented; };
    document.addEventListener("contextmenu", probe, false);
    ed.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    document.removeEventListener("contextmenu", probe, false);
    return seen;
  });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(120);
  menuInfo.closedByEscape = (await page.locator('.ui-menu[data-text-context-menu="true"]').count()) === 0;
  menuInfo.stillEditingAfterEscape = (await lastMsg.locator(".editor").count()) === 1;

  // 取消：恢复原样
  await lastMsg.locator('[data-act="edit-cancel"]').click();
  await page.waitForTimeout(150);
  const afterCancel = {
    editor: await lastMsg.locator(".editor").count(),
    text: (await lastMsg.locator(".bubble").innerText()).trim(),
  };

  // 再次进入编辑并发送
  await lastMsg.locator('[data-act="edit"]').click();
  await page.waitForTimeout(120);
  await lastMsg.locator(".editor").click();
  await page.keyboard.press("End");
  await page.keyboard.type("（补充：语气再克制一点）");
  await page.waitForTimeout(120);
  const editedText = (await lastMsg.locator(".editor").innerText()).trim();
  await lastMsg.locator('[data-act="edit-send"]').click();
  await page.waitForTimeout(300);

  const afterSend = {
    children: await page.locator("#editdemo > *").count(),
    lastUserText: (await page.locator('#editdemo .msg[data-role="user"]').last().locator(".bubble").innerText()).trim(),
    editButtons: await page.locator('#editdemo .msg[data-role="user"] [data-act="edit"]').count(),
    lastHasEdit: await page.locator('#editdemo .msg[data-role="user"]').last().locator('[data-act="edit"]').count(),
    pending: (await page.locator("#editdemo .assistant").last().innerText()).trim(),
    toast: (await page.locator("#toast").innerText()).trim(),
  };
  await page.locator("section.case").nth(4).screenshot({ path: path.resolve(__dirname, "preview-edit-send-ink.png") });

  await browser.close();
  console.log(JSON.stringify({
    ok: true,
    hiddenOpacity,
    hoverOpacity,
    copyOk,
    demoChildren: { before, after },
    composerText,
    toastText,
    edit: { editButtons, originalText, editorText, metaDisplay, hasButtons, menuInfo, afterCancel, editedText, afterSend },
    errors,
  }, null, 2));
})();
