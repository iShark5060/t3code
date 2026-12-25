import type { ColorValue } from "react-native";
import Svg, { G, Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      accessibilityLabel="DAL"
      height={props.height}
      width={props.height * (126.75 / 56.23)}
      viewBox="0.625 37 126.75 56.23"
    >
      <G transform="translate(-14.489847 5.310501)">
        <ThemedPath
          d="M15.115,87.921L15.115,31.689L33.331,31.689C41.731,31.689 48.211,34.131 52.771,39.015C57.331,43.899 59.611,50.856 59.611,59.885C59.611,68.861 57.367,75.777 52.879,80.635C48.391,85.493 42.019,87.921 33.763,87.921L15.115,87.921ZM27.643,76.675L33.331,76.675C37.939,76.675 41.323,75.302 43.483,72.557C45.643,69.811 46.723,65.561 46.723,59.805C46.723,54.05 45.643,49.8 43.483,47.054C41.323,44.309 37.939,42.936 33.331,42.936L27.643,42.936L27.643,76.675Z"
          color={props.color}
          colorClassName={props.colorClassName}
          fill="currentColor"
        />
        <ThemedPath
          d="M54.91,87.921L73.342,31.689L87.886,31.689L106.318,87.921L93.43,87.921L90.118,77.309L71.11,77.309L67.726,87.921L54.91,87.921ZM74.494,66.379L86.734,66.379L80.686,46.579L74.494,66.379Z"
          color={props.color}
          colorClassName={props.colorClassName}
          fill="currentColor"
        />
        <ThemedPath
          d="M106.44,87.921L106.44,31.689L118.968,31.689L118.968,76.675L141.864,76.675L141.864,87.921L106.44,87.921Z"
          color={props.color}
          colorClassName={props.colorClassName}
          fill="currentColor"
        />
      </G>
    </Svg>
  );
}
