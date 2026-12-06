import { describe, expect, it } from 'vitest'
import { pageKind } from './motion'

describe('pageKind', () => {
  it('list → detail is a push, detail → list a back, siblings a peer', () => {
    expect(pageKind('/lectures', '/lecture/3', false)).toBe('push')
    expect(pageKind('/admin/lectures', '/admin/lectures/3', false)).toBe('push')
    expect(pageKind('/admin/lectures/3', '/admin/lectures', false)).toBe('back')
    expect(pageKind('/admin/analytics', '/admin/health', false)).toBe('peer')
  })
  it('history back on the same level reverses', () => {
    expect(pageKind('/admin/analytics', '/admin/health', true)).toBe('back')
  })
})
