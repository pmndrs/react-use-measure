import * as React from 'react'
import { render, cleanup, RenderResult, fireEvent } from '@testing-library/react'
import Polyfill from 'resize-observer-polyfill'
import { afterEach, describe, it, expect, vi } from 'vitest'

import useMeasure, { Options } from '../src/index'

/**
 * Helpers
 */

const getBounds = (tools: RenderResult): DOMRect => JSON.parse(tools.getByTestId('box').innerHTML)
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function ignoreWindowErrors(test: () => void) {
  const onErrorBackup = window.onerror
  window.onerror = () => null
  const consoleError = console.error
  console.error = () => null

  test()

  window.onerror = onErrorBackup
  console.error = consoleError
}

/**
 * Tests
 */

afterEach(() => {
  cleanup()
  window.scrollTo({ top: 0, left: 0 })
})

describe('useMeasure', () => {
  type Props = {
    switchRef?: boolean
    scale?: number
    onRender?: () => void
    options?: Options
    polyfill?: boolean
    offsetSize?: boolean
  }

  function Test({ switchRef, options, onRender, polyfill, scale = 1, offsetSize = false }: Props) {
    const [ref, bounds] = useMeasure({ ...options, polyfill: polyfill ? Polyfill : undefined, offsetSize })
    const [big, setBig] = React.useState(false)

    if (onRender) {
      onRender()
    }

    return (
      <>
        <style>{'body, html { margin: 0; } body { height: 200vh; }'}</style>
        <div
          data-testid="wrapper"
          style={{
            transform: `scale(${scale})`,
            width: '500px',
            height: '500px',
            overflow: 'auto',
          }}
        >
          <div
            ref={!switchRef ? ref : undefined}
            data-testid="box"
            onClick={() => setBig(!big)}
            style={{
              width: `${big ? 400 : 200}px`,
              height: `${big ? 400 : 200}px`,
              overflow: 'hidden',
              fontSize: '8px',
            }}
          >
            {JSON.stringify(bounds)}
          </div>
          <div style={{ width: 2000, height: 2000 }} />
        </div>
        <div ref={switchRef ? ref : null}>Dummy</div>
      </>
    )
  }

  it('gives empty initial bounds on first render', async () => {
    const tools = render(<Test />)

    expect(getBounds(tools).width).toBe(0)
    expect(getBounds(tools).height).toBe(0)
    expect(getBounds(tools).top).toBe(0)
    expect(getBounds(tools).left).toBe(0)
  })

  it('renders 1 additional time after first render', async () => {
    let count = 0

    render(<Test onRender={() => count++} />)

    await nextFrame()

    expect(count).toBe(2)
  })

  it('gives correct dimensions and positions after initial render', async () => {
    const tools = render(<Test />)

    await nextFrame()

    expect(getBounds(tools).width).toBe(200)
    expect(getBounds(tools).height).toBe(200)
    expect(getBounds(tools).top).toBe(0)
    expect(getBounds(tools).left).toBe(0)
  })

  it('gives correct dimensions and positions when the tracked elements changes in size', async () => {
    const tools = render(<Test />)

    fireEvent.click(tools.getByTestId('box'))

    await nextFrame()

    expect(getBounds(tools).width).toBe(400)
    expect(getBounds(tools).height).toBe(400)
    expect(getBounds(tools).top).toBe(0)
    expect(getBounds(tools).left).toBe(0)
  })

  it('gives correct dimensions and positions when the page is scrolled', async () => {
    const tools = render(<Test options={{ scroll: true }} />)

    window.scrollTo({ top: 200 })

    await nextFrame()

    expect(getBounds(tools).top).toBe(-200)
    expect(getBounds(tools).left).toBe(0)
  })
  it('gives correct dimensions and positions when the wrapper is scrolled', async () => {
    const tools = render(<Test options={{ scroll: true }} />)

    tools.getByTestId('wrapper').scrollTo({ top: 200 })

    await nextFrame()

    expect(getBounds(tools).top).toBe(-200)
    expect(getBounds(tools).left).toBe(0)
  })

  it('gives correct size when offsetSize: true and parent is scaled', async () => {
    const tools = render(<Test offsetSize scale={0.8} />)

    await nextFrame()

    expect(getBounds(tools).width).toBe(200)
    expect(getBounds(tools).height).toBe(200)
  })

  it('gives correct size when offsetSize: false and parent is scaled', async () => {
    const tools = render(<Test scale={0.8} />)

    await nextFrame()

    expect(getBounds(tools).width).toBe(200 * 0.8)
    expect(getBounds(tools).height).toBe(200 * 0.8)
  })

  it('debounces the scroll events', async () => {
    const tools = render(<Test options={{ scroll: true, debounce: { scroll: 50, resize: 0 } }} />)

    const wrapper = tools.getByTestId('wrapper')

    wrapper.scrollTo({ top: 200 })
    await nextFrame()
    wrapper.scrollTo({ top: 201 })
    await nextFrame()
    wrapper.scrollTo({ top: 202 })
    await nextFrame()

    expect(getBounds(tools).top).toBe(0)

    await wait(100)
    expect(getBounds(tools).top).toBe(-202)
  })

  // this one fails and needs to be fixed
  it('detects changes in ref', async () => {
    const tools = render(<Test />)

    await wait(100)

    tools.rerender(<Test switchRef />)

    await nextFrame()

    expect(getBounds(tools).top).toBe(500)
  })

  it('disconnects the observer when the measured element is removed', async () => {
    const observe = vi.fn()
    const disconnect = vi.fn()
    class TrackingObserver extends ResizeObserver {
      observe(target: Element) {
        observe(target)
        super.observe(target)
      }

      disconnect() {
        disconnect()
        super.disconnect()
      }
    }

    function Detachable({ show, width = 200 }: { show: boolean; width?: number }) {
      const [ref, bounds] = useMeasure({ polyfill: TrackingObserver, scroll: true })
      return (
        <div data-testid="scroller" style={{ overflow: 'auto' }}>
          {show && <div ref={ref} style={{ width, height: 100 }} />}
          <output>{bounds.width}</output>
        </div>
      )
    }

    const tools = render(<Detachable show={false} />)
    const scroller = tools.getByTestId('scroller')
    const addListener = vi.spyOn(scroller, 'addEventListener')
    const removeListener = vi.spyOn(scroller, 'removeEventListener')
    tools.rerender(<Detachable show />)
    await nextFrame()
    expect(tools.getByRole('status').textContent).toBe('200')
    expect(observe).toHaveBeenCalledTimes(1)
    const scrollListener = addListener.mock.calls.find(([type]) => type === 'scroll')?.[1]
    expect(scrollListener).toEqual(expect.any(Function))

    tools.rerender(<Detachable show width={300} />)
    await nextFrame()
    expect(tools.getByRole('status').textContent).toBe('300')
    expect(observe).toHaveBeenCalledTimes(1)

    tools.rerender(<Detachable show={false} />)
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(removeListener).toHaveBeenCalledWith('scroll', scrollListener, true)

    tools.rerender(<Detachable show width={400} />)
    await nextFrame()
    expect(tools.getByRole('status').textContent).toBe('400')
    expect(observe).toHaveBeenCalledTimes(2)
  })

  it('throws an descriptive error when the browser does not support ResizeObserver', () => {
    const RO = (window as any).ResizeObserver
    ;(window as any).ResizeObserver = null

    ignoreWindowErrors(() => {
      expect(() => render(<Test />)).toThrow(
        'This browser does not support ResizeObserver out of the box. See: https://github.com/react-spring/react-use-measure/#resize-observer-polyfills',
      )
    })
    ;(window as any).ResizeObserver = RO
  })

  it('does not throw when a ResizeObserver polyfill was provided', () => {
    const RO = (window as any).ResizeObserver
    ;(window as any).ResizeObserver = null

    ignoreWindowErrors(() => {
      expect(() => render(<Test polyfill />)).not.toThrow(
        'This browser does not support ResizeObserver out of the box. See: https://github.com/react-spring/react-use-measure/#resize-observer-polyfills',
      )
    })
    ;(window as any).ResizeObserver = RO
  })
})
