// 导航组件：原生自定义元素 book-list / volume-tree，模板在 nav.html 中共享
import { element } from "../../shared/dom.js";
import { formatNumber } from "../../shared/format.js";

const TEMPLATE_IDS = ["book-item-template", "volume-group-template", "chapter-link-template"];

function embeddedTemplates() {
  const found = {};
  for (const id of TEMPLATE_IDS) {
    const node = document.getElementById(id);
    if (node) found[id] = node;
  }
  return Object.keys(found).length === TEMPLATE_IDS.length ? found : null;
}

async function loadTemplates() {
  const embedded = embeddedTemplates();
  if (embedded) return embedded;
  const response = await fetch(new URL("./nav.html", import.meta.url));
  if (!response.ok) throw new Error(`无法读取导航组件模板：HTTP ${response.status}`);
  const holder = document.createElement("div");
  holder.innerHTML = await response.text();
  const loaded = {};
  for (const id of TEMPLATE_IDS) {
    const node = holder.querySelector(`#${id}`);
    if (!node) throw new Error(`导航组件模板缺少 #${id}`);
    loaded[id] = node;
  }
  return loaded;
}

const templates = await loadTemplates();
const fillers = new WeakMap();

function cloneTemplate(id) {
  return templates[id].content.firstElementChild.cloneNode(true);
}

function markCurrent(container) {
  const current = container.dataset.currentChapter || "";
  for (const link of container.querySelectorAll(".chapter-link")) {
    const active = link.dataset.chapterId === current;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

class BookListElement extends HTMLElement {
  render({ books, currentSlug, hrefFor }) {
    const signature = books.map((book) => `${book.slug}\t${book.title}`).join("\n");
    if (this.dataset.bookSignature !== signature) {
      this.replaceChildren();
      for (const book of books) {
        const link = cloneTemplate("book-item-template");
        link.textContent = book.title;
        link.href = hrefFor(book.slug);
        link.dataset.slug = book.slug;
        link.title = book.title;
        this.append(link);
      }
      this.dataset.bookSignature = signature;
    }
    for (const link of this.querySelectorAll(".book-item")) {
      if (link.dataset.slug === currentSlug) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }
}

class VolumeTreeElement extends HTMLElement {
  render({ volumes, currentChapterId, currentVolumeId, hrefFor, eventUnit = "条事件", signature = "" }) {
    const treeSignature = signature || volumes.map((volume) => `${volume.id}:${volume.title}`).join("|");
    if (this.dataset.treeSignature !== treeSignature) {
      this.replaceChildren();
      if (volumes.length === 0) {
        this.append(element("p", "loading-copy", "本书没有卷章目录。"));
      }
      for (const volume of volumes) {
        const details = cloneTemplate("volume-group-template");
        details.dataset.volumeId = volume.id;
        details.open = volume.id === currentVolumeId;
        details.querySelector(".volume-title").textContent = volume.title;
        details.querySelector(".volume-count").textContent = `${formatNumber((volume.chapters || []).length)} 章`;
        const chapterList = details.querySelector(".chapter-list");
        const fill = () => {
          if (chapterList.childElementCount > 0) return;
          const fragment = document.createDocumentFragment();
          for (const chapter of volume.chapters || []) {
            const link = cloneTemplate("chapter-link-template");
            link.href = hrefFor(chapter.id);
            link.title = chapter.title;
            link.dataset.chapterId = chapter.id;
            link.querySelector(".chapter-link-title").textContent = chapter.title;
            const count = link.querySelector(".chapter-event-count");
            count.textContent = chapter.event_count ? String(chapter.event_count) : "";
            count.classList.toggle("has-events", Boolean(chapter.event_count));
            count.setAttribute("aria-label", `${chapter.event_count} ${eventUnit}`);
            fragment.append(link);
          }
          chapterList.append(fragment);
        };
        fillers.set(details, fill);
        if (details.open) fill();
        details.addEventListener("toggle", () => {
          if (!details.open) return;
          fill();
          markCurrent(this);
        });
        this.append(details);
      }
      this.dataset.treeSignature = treeSignature;
    }

    for (const details of this.querySelectorAll(".volume-group")) {
      if (details.dataset.volumeId === currentVolumeId && !details.open) details.open = true;
      if (details.open) fillers.get(details)?.();
    }
    this.dataset.currentChapter = currentChapterId || "";
    markCurrent(this);
  }
}

customElements.define("book-list", BookListElement);
customElements.define("volume-tree", VolumeTreeElement);
