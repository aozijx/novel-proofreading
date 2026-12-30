// 共享工作区外框渲染编排：页头与侧栏各自渲染，这里只按顺序调度
import { bookHash } from "../router.js";
import { state } from "../store.js";
import { workspaceDom } from "./dom.js";
import { renderHeaderTitle, renderHeaderTools, renderModeSwitch, renderSkipLink } from "./header.js";
import { renderCover, renderStats, renderVolumes } from "./sidebar.js";

export function renderShell(): void {
  const d = workspaceDom();
  const book = state.book;
  const index = state.index;
  if (!book || !index) return;
  d.bookList.render({
    books: state.books,
    currentSlug: book.slug,
    hrefFor: (slug) => bookHash(slug, state.mode),
  });
  renderSkipLink(d);
  renderCover(d, book);
  renderStats(d, index);
  renderVolumes(d, book, index);
  renderHeaderTools();
  renderModeSwitch();
  renderHeaderTitle();
}
