// 书目/卷章结构查询
export function allChapters(volumes) {
  return volumes.flatMap((volume) => volume.chapters || []);
}

export function findChapterLocation(volumes, chapterId) {
  for (const volume of volumes) {
    const chapter = (volume.chapters || []).find((item) => item.id === chapterId);
    if (chapter) return { volume, chapter };
  }
  return null;
}
