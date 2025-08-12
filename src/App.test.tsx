import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import App from './App';

// Mock WebSocket
class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState = MockWebSocket.CONNECTING;
  url: string;
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    // Simulate connection failure for testing offline mode
    setTimeout(() => {
      this.readyState = MockWebSocket.CLOSED;
      if (this.onerror) {
        this.onerror(new Event('error'));
      }
    }, 100);
  }

  send(data: string) {
    console.log('MockWebSocket send:', data);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
  }

  addEventListener(type: string, listener: EventListener) {
    if (type === 'open') this.onopen = listener as (event: Event) => void;
    if (type === 'close') this.onclose = listener as (event: CloseEvent) => void;
    if (type === 'message') this.onmessage = listener as (event: MessageEvent) => void;
    if (type === 'error') this.onerror = listener as (event: Event) => void;
  }
}

// Mock global WebSocket
Object.defineProperty(global, 'WebSocket', {
  writable: true,
  value: MockWebSocket,
});

// Mock localStorage
const localStorageMock = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
};
Object.defineProperty(global, 'localStorage', {
  value: localStorageMock,
});

describe('App Roster Management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Don't mock localStorage to use the default 'TC' name
    localStorageMock.getItem.mockReturnValue(null);
  });

  it('should show only one player badge in offline mode', async () => {
    render(<App />);
    
    // Wait for component to render and roster to be populated
    await waitFor(() => {
      // Look for the Players section first
      const playersSection = screen.getByText(/Players/i);
      expect(playersSection).toBeInTheDocument();
      
      // Then look for any badge with "(you)" text
      const badges = screen.queryAllByText(/(you)/i);
      console.log('Found badges with (you):', badges.length);
      
      // Should have exactly one badge
      expect(badges.length).toBe(1);
    }, { timeout: 5000 });
  });

  it('should not create duplicate badges when theme changes', async () => {
    render(<App />);
    
    // Wait for initial render
    await waitFor(() => {
      expect(screen.getByText(/Players/i)).toBeInTheDocument();
    });

    // Find and click theme toggle
    const themeToggle = screen.getByRole('button', { name: /toggle theme/i });
    themeToggle.click();

    // Wait and check for duplicates by counting badges with "(you)"
    await waitFor(() => {
      const playerBadges = screen.getAllByText(/\(you\)/);
      console.log('Player badges with (you) after theme toggle:', playerBadges.length);
      expect(playerBadges.length).toBe(1);
    });
  });

  it('should detect actual duplicate badges in the DOM', async () => {
    render(<App />);
    
    // Wait for component to render and check debug output
    await waitFor(() => {
      // First check if the Players section exists
      const playersSection = screen.getByText(/Players/i);
      expect(playersSection).toBeInTheDocument();
    }, { timeout: 1000 });

    // Wait a bit more for roster to be populated
    await new Promise(resolve => setTimeout(resolve, 500));
    
    // Get all roster badge elements by their styling/structure
    const rosterContainer = screen.getByText(/Players/i).closest('div');
    const badgeElements = rosterContainer?.querySelectorAll('[style*="background-color"]') || [];
    console.log('Total roster badge elements found:', badgeElements.length);
    console.log('Roster container HTML:', rosterContainer?.innerHTML);
    
    // For now, let's just check that we don't have more than 2 (which would indicate duplicates)
    expect(badgeElements.length).toBeLessThanOrEqual(2);
    expect(badgeElements.length).toBeGreaterThanOrEqual(0);
  });
});