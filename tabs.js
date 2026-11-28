// ページ（タブ）の切り替え．隠したページも DOM に残るので，入力や設定は切り替えても消えない
(() => {
  const tabs = Array.from(document.querySelectorAll(".tab-bar [role='tab']"));
  const siteName = "文章整形・比較";
  // ページごとのスクロール位置．戻ってきたときに元の位置から続けられるようにする
  const scrollPositions = new Map();
  let activeTab = null;

  const tabForHash = (hash) =>
    tabs.find((tab) => `#${tab.dataset.page}` === hash) || tabs[0];

  const hashForTab = (tab) => (tab === tabs[0] ? "" : `#${tab.dataset.page}`);

  const showTab = (tab) => {
    if (tab === activeTab) {
      return;
    }

    if (activeTab) {
      scrollPositions.set(activeTab, window.scrollY);
    }

    for (const candidate of tabs) {
      const selected = candidate === tab;
      candidate.setAttribute("aria-selected", String(selected));
      candidate.tabIndex = selected ? 0 : -1;
      document.getElementById(candidate.getAttribute("aria-controls")).hidden =
        !selected;
    }

    document.title = `${tab.dataset.title} | ${siteName}`;

    if (scrollPositions.has(tab)) {
      window.scrollTo(0, scrollPositions.get(tab));
    }

    activeTab = tab;
  };

  // URL に #compare などを残し，リロードやブラウザの「戻る」でも同じページを開く
  const selectTab = (tab) => {
    showTab(tab);

    const hash = hashForTab(tab);

    if (location.hash === hash) {
      return;
    }

    try {
      history.pushState(null, "", hash || location.pathname + location.search);
    } catch {
      location.hash = hash;
    }
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab));

    // WAI-ARIA のタブと同じく，左右キーと Home / End で隣のタブへ移る
    tab.addEventListener("keydown", (event) => {
      const targets = {
        ArrowLeft: index - 1,
        ArrowRight: index + 1,
        Home: 0,
        End: tabs.length - 1,
      };

      if (!(event.key in targets)) {
        return;
      }

      event.preventDefault();

      const next = tabs[(targets[event.key] + tabs.length) % tabs.length];
      selectTab(next);
      next.focus();
    });
  });

  window.addEventListener("popstate", () => showTab(tabForHash(location.hash)));
  window.addEventListener("hashchange", () =>
    showTab(tabForHash(location.hash)),
  );

  showTab(tabForHash(location.hash));
})();
