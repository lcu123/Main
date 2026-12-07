<?php
/**
 * Copies FieldRoutes photos into the media library. FieldRoutes' file links die after 15 days, so photos are copied at pull time.
 * Every copy is turned upright and stripped of all metadata (GPS, camera, dates): no photo carries location data.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Photos {

	/** Longest side kept, in pixels. Phone photos are 4000+; the site never shows one wider than 1600. Smaller files copy and resize faster. */
	const MAX_EDGE = 1600;

	/**
	 * @param string $url       FieldRoutes documentLink.
	 * @param int    $post_id   Job the photo belongs to.
	 * @param string $base_name Safe file name stem, e.g. rodent-exclusion-rocklin-ca-20261204-1 (no names, no streets).
	 * @return int Attachment ID.
	 * @throws ZJM_FR_Error
	 */
	public static function copy( $url, $post_id, $base_name ) {
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';

		$tmp = download_url( $url, 60 );
		if ( is_wp_error( $tmp ) ) {
			throw new ZJM_FR_Error( 'Photo download failed: ' . $tmp->get_error_message() );
		}

		$type = wp_get_image_mime( $tmp );
		if ( ! in_array( $type, array( 'image/jpeg', 'image/png', 'image/webp', 'image/heic' ), true ) ) {
			wp_delete_file( $tmp );
			throw new ZJM_FR_Error( 'Not a photo: ' . (string) $type );
		}

		$clean = self::strip( $tmp, $type );
		if ( ! $clean ) {
			wp_delete_file( $tmp );
			throw new ZJM_FR_Error( 'Could not strip photo metadata, so the photo was not kept.' );
		}

		$file = array(
			'name'     => sanitize_file_name( $base_name ) . '.jpg',
			'tmp_name' => $clean,
		);
		$id = media_handle_sideload( $file, $post_id );
		if ( $clean !== $tmp ) {
			wp_delete_file( $tmp );
		}
		if ( is_wp_error( $id ) ) {
			wp_delete_file( $clean );
			throw new ZJM_FR_Error( 'Photo save failed: ' . $id->get_error_message() );
		}
		update_post_meta( $id, '_zjm_job_photo', (int) $post_id );
		return (int) $id;
	}

	/**
	 * Re-encode as an upright JPEG with no metadata. Returns the path of the clean file, or false.
	 * The full-size file gets EWWW's WebP copy and WordPress's sizes after this, from a file that has nothing left to leak.
	 */
	public static function strip( $path, $type ) {
		$out = $path . '-clean.jpg';
		$max = self::MAX_EDGE;
		if ( class_exists( 'Imagick' ) ) {
			try {
				$im = new Imagick( $path );
				if ( method_exists( $im, 'autoOrient' ) ) {
					$im->autoOrient();
				}
				if ( max( $im->getImageWidth(), $im->getImageHeight() ) > $max ) {
					$im->scaleImage( $max, $max, true );
				}
				$im->stripImage();
				$im->setImageFormat( 'jpeg' );
				$im->setImageCompressionQuality( 85 );
				$im->writeImage( $out );
				$im->clear();
				return self::has_no_gps( $out ) ? $out : false;
			} catch ( Exception $e ) {
				// fall through to GD
			}
		}
		if ( 'image/heic' === $type || ! function_exists( 'imagecreatefromstring' ) ) {
			return false;
		}
		$img = imagecreatefromstring( file_get_contents( $path ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		if ( ! $img ) {
			return false;
		}
		if ( 'image/jpeg' === $type && function_exists( 'exif_read_data' ) ) {
			$exif = @exif_read_data( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			$turn = array( 3 => 180, 6 => -90, 8 => 90 );
			if ( ! empty( $exif['Orientation'] ) && isset( $turn[ $exif['Orientation'] ] ) ) {
				$img = imagerotate( $img, $turn[ $exif['Orientation'] ], 0 );
			}
		}
		$w = imagesx( $img );
		$h = imagesy( $img );
		if ( max( $w, $h ) > $max ) {
			$scaled = $w >= $h ? imagescale( $img, $max ) : imagescale( $img, (int) round( $w * $max / $h ), $max );
			if ( $scaled ) {
				imagedestroy( $img );
				$img = $scaled;
			}
		}
		$ok = imagejpeg( $img, $out, 85 ); // GD writes no EXIF at all
		imagedestroy( $img );
		return ( $ok && self::has_no_gps( $out ) ) ? $out : false;
	}

	/** Last check before a file is kept. */
	public static function has_no_gps( $path ) {
		if ( function_exists( 'exif_read_data' ) ) {
			$exif = @exif_read_data( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( is_array( $exif ) && ( isset( $exif['GPSLatitude'] ) || isset( $exif['GPSLongitude'] ) ) ) {
				return false;
			}
		}
		return false === strpos( (string) file_get_contents( $path, false, null, 0, 65536 ), 'GPSLatitude' ); // phpcs:ignore WordPress.WP.AlternativeFunctions
	}

	/** Delete a job's copied photos (used by Reject and the 30-day clean-up). */
	public static function delete_for_job( $post_id ) {
		$ids = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'any',
				'posts_per_page' => -1,
				'fields'         => 'ids',
				'meta_key'       => '_zjm_job_photo', // phpcs:ignore WordPress.DB.SlowDBQuery
				'meta_value'     => (int) $post_id,   // phpcs:ignore WordPress.DB.SlowDBQuery
			)
		);
		foreach ( $ids as $id ) {
			wp_delete_attachment( $id, true );
		}
		update_post_meta( $post_id, 'zjm_photo_ids', array() );
	}
}
