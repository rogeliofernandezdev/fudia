export function connectViewportPlayback(
  root: HTMLElement,
  advance: () => void,
  interval: number,
) {
  const button = root.querySelector<HTMLButtonElement>("[data-playback-toggle]");
  const label = button?.querySelector<HTMLElement>("[data-playback-label]");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let playing = !reducedMotion.matches;
  let inView = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    clearTimeout(timer);
    if (!playing || !inView || document.hidden) return;
    timer = setTimeout(() => {
      advance();
      schedule();
    }, interval);
  };

  const setPlaying = (value: boolean) => {
    playing = value;
    if (button) button.dataset.playing = String(playing);
    if (label) label.textContent = playing ? "Pausar" : "Reproducir";
    schedule();
  };

  button?.addEventListener("click", () => setPlaying(!playing));
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) setPlaying(false);
  });
  document.addEventListener("visibilitychange", schedule);
  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= 0.2;
    schedule();
  }, { threshold: 0.2 }).observe(root);
  setPlaying(playing);

  return { pause: () => setPlaying(false) };
}
