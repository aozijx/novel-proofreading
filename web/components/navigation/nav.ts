// 导航组件：原生自定义元素 book-list / volume-tree，模板在 nav.html 中共享
import { child, element } from "../../shared/dom.js";
import { formatNumber } from "../../shared/format.js";
import { templatesFromHTML } from "../../shared/templates.js";
import type { BookListOptions, VolumeTreeOptions } from "../../types.js";
import navHtml from "./nav.html?raw";

const TEMPLATE_IDS = ["book-item-template", "volume-group-template", "chapter-link-template"];

const navTemplates = templatesFromHTML(TEMPLATE_IDS, navHtml);
const fillers = new WeakMap<HTMLElement, () => void>();

function cloneTemplate<T extends HTMLElement = HTMLElement>(id: string): T {
  const template = navTemplates[id];
  if (!template) throw new Error(`缺少导航模板：${id}`);
  const node = template.content.firstElementChild;
  if (!node) throw new Error(`导航模板 #${id} 为空`);
  return node.cloneNode(true) as T;
}

class BookListElement extends HTMLElement {
  private activeLink: HTMLAnchorElement | null = null;
  private activeSlug: string | null = null;

  render({ books, currentSlug, hrefFor }: BookListOptions): void {
    const signature = books.map((book) => `${book.slug}\t${book.title}`).join("\n");
    if (this.dataset.bookSignature !== signature) {
      const fragment = document.createDocumentFragment();
      for (const book of books) {
        const link = cloneTemplate<HTMLAnchorElement>("book-item-template");
        link.textContent = book.title;
        link.href = hrefFor(book.slug);
        link.dataset.slug = book.slug;
        link.title = book.title;
        fragment.append(link);
      }
      this.replaceChildren(fragment);
      this.dataset.bookSignature = signature;
      this.activeLink = null;
      this.activeSlug = null;
    }
    if (this.activeSlug === currentSlug) return;
    if (this.activeLink) this.activeLink.removeAttribute("aria-current");
    this.activeLink = Array.from(this.querySelectorAll<HTMLAnchorElement>(".book-item"))
      .find((link) => link.dataset.slug === currentSlug) || null;
    this.activeSlug = currentSlug ?? null;
    if (this.activeLink) this.activeLink.setAttribute("aria-current", "page");
  }
}

class VolumeTreeElement extends HTMLElement {
  private chapterLinks = new Map<string, HTMLAnchorElement>();
  private activeLink: HTMLAnchorElement | null = null;
  private activeChapter: string | null = null;
  private volumeGroups: HTMLDetailsElement[] = [];

  markCurrent(): void {
    const current = this.dataset.currentChapter || "";
    const next = current ? this.chapterLinks.get(current) || null : null;
    if (this.activeLink === next && this.activeChapter === current) return;
    if (this.activeLink) {
      this.activeLink.classList.remove("active");
      this.activeLink.removeAttribute("aria-current");
    }
    this.activeLink = next;
    this.activeChapter = current;
    if (next) {
      next.classList.add("active");
      next.setAttribute("aria-current", "page");
    }
  }

  render({ volumes, currentChapterId, currentVolumeId, hrefFor, eventUnit = "条事件", signature = "" }: VolumeTreeOptions): void {
    const treeSignature = signature || volumes.map((volume) => `${volume.id}:${volume.title}`).join("|");
    if (this.dataset.treeSignature !== treeSignature) {
      const fragment = document.createDocumentFragment();
      this.chapterLinks = new Map();
      this.activeLink = null;
      this.activeChapter = null;
      this.volumeGroups = [];
      if (volumes.length === 0) {
        fragment.append(element("p", "loading-copy", "本书没有卷章目录。"));
      }
      for (const volume of volumes) {
        const details = cloneTemplate<HTMLDetailsElement>("volume-group-template");
        details.dataset.volumeId = volume.id;
        details.open = volume.id === currentVolumeId;
        child(details, ".volume-title", "卷模板").textContent = volume.title;
        child(details, ".volume-count", "卷模板").textContent = `${formatNumber((volume.chapters || []).length)} 章`;
        const chapterList = child(details, ".chapter-list", "卷模板");
        const fill = (): void => {
          if (chapterList.childElementCount > 0) return;
          const listFragment = document.createDocumentFragment();
          for (const chapter of volume.chapters || []) {
            const link = cloneTemplate<HTMLAnchorElement>("chapter-link-template");
            link.href = hrefFor(chapter.id);
            link.title = chapter.title;
            link.dataset.chapterId = chapter.id;
            child(link, ".chapter-link-title", "章模板").textContent = chapter.title;
            const count = child(link, ".chapter-event-count", "章模板");
            count.textContent = chapter.event_count ? String(chapter.event_count) : "";
            count.classList.toggle("has-events", Boolean(chapter.event_count));
            count.setAttribute("aria-label", `${chapter.event_count} ${eventUnit}`);
            this.chapterLinks.set(chapter.id, link);
            listFragment.append(link);
          }
          chapterList.append(listFragment);
        };
        fillers.set(details, fill);
        if (details.open) fill();
        details.addEventListener("toggle", () => {
          if (!details.open) return;
          fill();
          this.markCurrent();
        });
        this.volumeGroups.push(details);
        fragment.append(details);
      }
      this.replaceChildren(fragment);
      this.dataset.treeSignature = treeSignature;
    }

    for (const details of this.volumeGroups) {
      if (details.dataset.volumeId === currentVolumeId && !details.open) details.open = true;
      if (details.open) fillers.get(details)?.();
    }
    this.dataset.currentChapter = currentChapterId || "";
    this.markCurrent();
  }
}

customElements.define("book-list", BookListElement);
customElements.define("volume-tree", VolumeTreeElement);
