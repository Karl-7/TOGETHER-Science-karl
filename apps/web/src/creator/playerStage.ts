// The lab player loads lazily; a View Transition into it holds the old frame until its stage (or skeleton) is in the page.
export const playerStageShown = () => !!document.querySelector('.lv-stage, .lv-skeleton');
