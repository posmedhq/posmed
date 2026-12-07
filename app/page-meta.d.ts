declare module '#app' {
  interface PageMeta {
    // See app/middleware/auth.global.ts.
    auth?: 'user' | 'guest' | 'public' | 'none'
    // Pages with a narrow centered column (max-w-3xl), so banners from the layout line up with it.
    narrow?: boolean
  }
}

export {}
