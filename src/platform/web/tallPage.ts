/**
 * Keeps the page as high as the screen.
 *
 * iOS tells Safari two heights, not always at the same moment: that of the screen, where everything
 * `fixed` goes, and that of the page. After unfolding the Duo the page once seems to have stayed at
 * 587 while the screen had 669. Safari may ignore touches below the end of the page. It also cut off the tools
 * there, but `transform` in paint.css and lab.css takes care of that.
 */
export function keepPageTall(note: (what: string) => void): void {
  const measure = (css: string) => {
    const box = document.createElement('div');
    box.style.cssText = `position:${css};top:0;left:0;width:1px;visibility:hidden;pointer-events:none`;
    document.body.append(box);
    return box;
  };
  const screen = measure('fixed;bottom:0');
  const page = measure('absolute;height:100%');
  let different = false;
  const observer = new ResizeObserver(() => {
    const [high, low] = [screen.clientHeight, page.clientHeight];
    document.body.style.height = `${high}px`;
    if (high !== low) note(`page ${low} high, screen ${high}`);
    else if (different) note(`page and screen both ${high} high again`);
    different = high !== low;
  });
  observer.observe(screen);
  observer.observe(page);
}
