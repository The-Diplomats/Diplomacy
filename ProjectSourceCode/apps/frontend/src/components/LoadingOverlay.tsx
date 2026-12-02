import { useMapData } from '../features/map/useMapData';
import { LoadFailedScreen } from './LoadFailedScreen';
import { LoadingScreen } from './LoadingScreen';

export function LoadingOverlay() {
  const { isLoading, isError, refetch } = useMapData();

  if (isError) {
    return <LoadFailedScreen title="Couldn't load the map" onRetry={() => void refetch()} />;
  }

  if (!isLoading) {
    return null;
  }

  return <LoadingScreen label="Loading the map" />;
}
