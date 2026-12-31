import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Icon } from "../src/shared/ui/Icon";

jest.mock("react-native", () => {
  const { Animated } = jest.requireActual("./mocks/nativeMotion");
  const player = { start: jest.fn(), stop: jest.fn() };
  const listener = { remove: jest.fn() };
  return {
    Animated: { ...Animated, timing: jest.fn(() => player) },
    Easing: { out: jest.fn() },
    AccessibilityInfo: {
      isReduceMotionEnabled: jest.fn(),
      addEventListener: jest.fn(() => listener),
    },
    player,
    listener,
  };
});

it("defers initial native selection, cancels a pan and shares one motion preference observer", async () => {
  const { AccessibilityInfo, player, listener } = jest.requireMock("react-native");
  let ready!: (value: boolean) => void;
  AccessibilityInfo.isReduceMotionEnabled.mockReturnValue(
    new Promise<boolean>((resolve) => {
      ready = resolve;
    }),
  );
  let tree!: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(
        <>
          <Icon name="wallet" active />
          <Icon name="people" />
        </>,
      );
    });
    expect(AccessibilityInfo.addEventListener).toHaveBeenCalledTimes(1);
    expect(player.start).not.toHaveBeenCalled();
    await act(async () => {
      ready(false);
    });
    expect(player.start).toHaveBeenCalledTimes(1);
    const press = tree.root.findAll((child) => !!child.props?.onTouchStart)[0].props;
    press.onTouchStart();
    press.onTouchMove();
    press.onTouchEnd();
    expect(player.start).toHaveBeenCalledTimes(1);
    press.onTouchStart();
    press.onTouchEnd();
    expect(player.start).toHaveBeenCalledTimes(2);
    const change = AccessibilityInfo.addEventListener.mock.calls[0][1];
    change(true);
    press.onTouchStart();
    press.onTouchEnd();
    expect(player.start).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => {
      tree?.unmount();
    });
  }
  expect(listener.remove).toHaveBeenCalledTimes(1);
});
