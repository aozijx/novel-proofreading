// 书目工作区：侧栏 + 页头书目信息 + 视图容器；阅读与审阅页面各挂一份，随视图一起销毁
import { templatesFromHTML } from "../shared/templates.js";
import workspaceHtml from "./workspace/index.html?raw";
import { clearHeaderContent, mountHeaderContent } from "../components/app-header/index.js";
import { setExpandedVolume, state } from "./store.js";
import { clearWorkspaceDom, createWorkspaceDom, type WorkspaceDom } from "./workspace/dom.js";
import { renderShell } from "./workspace/frame.js";

const templates = templatesFromHTML(
  ["workspace-template", "book-heading-template", "book-actions-template"],
  workspaceHtml,
);

export interface BookWorkspace {
  dom: WorkspaceDom;
  destroy(): void;
}

function bindWorkspace(d: WorkspaceDom): void {
  d.volumeList.addEventListener("volume-toggle", (event) => {
    const detail = (event as CustomEvent<{ volumeId?: string; open?: boolean }>).detail;
    if (detail?.volumeId) setExpandedVolume(detail.volumeId, Boolean(detail.open));
  });
  d.bookList.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[data-slug]");
    if (link && link.dataset.slug === state.book?.slug && state.scope === "chapter") {
      event.preventDefault();
    }
  });
  // 点封面检查更新：版本检查在应用层，这里只发一条消息，避免互相 import
  d.bookCoverButton.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("proofread:check-update"));
  });
}

// 挂载一份书目工作区：外壳只提供 #page-root，侧栏与页头书目信息都由这里生成
export function mountWorkspace(host: HTMLElement): BookWorkspace {
  clearWorkspaceDom();
  host.replaceChildren(templates["workspace-template"].content.cloneNode(true));
  // 页头书目与操作先就位：目录开关在页头里，取节点时要已经挂在文档上
  mountHeaderContent(
    templates["book-heading-template"].content.cloneNode(true),
    templates["book-actions-template"].content.cloneNode(true),
  );
  const dom = createWorkspaceDom();
  bindWorkspace(dom);
  renderShell();
  return {
    dom,
    destroy: () => {
      clearHeaderContent();
      host.replaceChildren();
      clearWorkspaceDom();
    },
  };
}
