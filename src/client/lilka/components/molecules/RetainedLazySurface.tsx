import { type ReactNode, useEffect, useState } from "react";
/** Delay the first mount, then preserve owned dirty state across panel changes. */
export function RetainedLazySurface({
	active,
	children,
}: {
	active: boolean;
	children: ReactNode;
}) {
	const [opened, setOpened] = useState(active);
	useEffect(() => {
		if (active) setOpened(true);
	}, [active]);
	return opened || active ? children : null;
}
