// Native dialogs contain keyboard focus and restore it on dismissal.
export const vReviewDialog = {
  mounted(el) {
    el.showModal()
  },
  beforeUnmount(el) {
    el.close()
  }
}
