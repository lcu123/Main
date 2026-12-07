<?php
/**
 * Copies FieldRoutes photos into the media library. FieldRoutes' file links die after 15 days, so photos are copied at pull time.
 * Every copy is turned upright and stripped of all metadata (GPS, camera, dates). Then the job's blurred map point
 * (never the house) is written back as the photo's GPS tag, on the full-size file and on every size WordPress makes.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Photos {

	/** Longest side kept, in pixels. Phone photos are 4000+; the site never shows one wider than 1600. Smaller files copy and resize faster. */
	const MAX_EDGE = 1600;

	/** Blurred point for the photo being saved right now, so the sizes WordPress makes from it get the same tag. */
	private static $stamp = null;

	/**
	 * @param string $url       FieldRoutes documentLink.
	 * @param int    $post_id   Job the photo belongs to.
	 * @param string $base_name Safe file name stem, e.g. rodent-exclusion-rocklin-ca-20261204-1 (no names, no streets).
	 * @return int Attachment ID.
	 * @throws ZJM_FR_Error
	 */
	public static function copy( $url, $post_id, $base_name, $lat = null, $lng = null ) {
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

		$point = ( is_numeric( $lat ) && is_numeric( $lng ) ) ? array( (float) $lat, (float) $lng ) : null;
		if ( $point ) {
			self::geotag( $clean, $point[0], $point[1] );
		}

		$file = array(
			'name'     => sanitize_file_name( $base_name ) . '.jpg',
			'tmp_name' => $clean,
		);
		self::$stamp = $point;
		$id          = media_handle_sideload( $file, $post_id );
		self::$stamp = null;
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

	/**
	 * After WordPress makes a photo's sizes (it drops their metadata), tag each size with the same blurred point.
	 * Hooked to wp_generate_attachment_metadata; acts only while copy() is saving a job photo.
	 */
	public static function tag_sizes( $meta, $attachment_id ) {
		if ( self::$stamp && is_array( $meta ) ) {
			self::tag_files( $attachment_id, $meta, self::$stamp[0], self::$stamp[1] );
		}
		return $meta;
	}

	/** Tag a job's photos again with its current point (the office moved it to city level). */
	public static function retag_job( $post_id ) {
		$lat = get_post_meta( $post_id, 'zjm_lat', true );
		$lng = get_post_meta( $post_id, 'zjm_lng', true );
		if ( ! is_numeric( $lat ) || ! is_numeric( $lng ) ) {
			return;
		}
		$ids = (array) get_post_meta( $post_id, '_zjm_all_photo_ids', true );
		foreach ( $ids as $id ) {
			self::tag_files( (int) $id, wp_get_attachment_metadata( (int) $id ), (float) $lat, (float) $lng );
		}
	}

	private static function tag_files( $attachment_id, $meta, $lat, $lng ) {
		$main = get_attached_file( $attachment_id );
		if ( ! $main ) {
			return;
		}
		$files = array( $main );
		if ( is_array( $meta ) && ! empty( $meta['sizes'] ) ) {
			foreach ( $meta['sizes'] as $size ) {
				if ( ! empty( $size['file'] ) ) {
					$files[] = path_join( dirname( $main ), $size['file'] );
				}
			}
		}
		foreach ( array_unique( $files ) as $f ) {
			if ( is_file( $f ) && 'image/jpeg' === wp_get_image_mime( $f ) ) {
				self::geotag( $f, $lat, $lng );
			}
		}
	}

	/**
	 * Write a GPS tag (latitude and longitude only, nothing else) into a JPEG. Any older EXIF block is dropped first,
	 * so the file holds this point and nothing more. Plain PHP: no extension can write EXIF.
	 */
	public static function geotag( $path, $lat, $lng ) {
		$jpg = file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		if ( false === $jpg || "\xFF\xD8" !== substr( $jpg, 0, 2 ) ) {
			return false;
		}
		// Drop any APP1 EXIF segment already there (walk the segments up to the image data).
		$pos  = 2;
		$keep = "\xFF\xD8";
		$len  = strlen( $jpg );
		while ( $pos + 4 <= $len && "\xFF" === $jpg[ $pos ] ) {
			$marker = ord( $jpg[ $pos + 1 ] );
			if ( 0xDA === $marker || 0xD9 === $marker ) {
				break; // image data starts: the rest is copied as it is
			}
			$seg = unpack( 'n', substr( $jpg, $pos + 2, 2 ) )[1];
			$blk = substr( $jpg, $pos, $seg + 2 );
			if ( ! ( 0xE1 === $marker && 'Exif' === substr( $blk, 4, 4 ) ) ) {
				$keep .= $blk;
			}
			$pos += $seg + 2;
		}
		$rest = substr( $jpg, $pos );

		$dms = function ( $v ) {
			$v   = abs( $v );
			$d   = (int) floor( $v );
			$m   = (int) floor( ( $v - $d ) * 60 );
			$sec = (int) round( ( ( $v - $d ) * 60 - $m ) * 60 * 10000 );
			if ( $sec >= 600000 ) { // rounding reached 60 seconds
				$sec = 0;
				$m++;
			}
			return pack( 'NNNNNN', $d, 1, $m, 1, $sec, 10000 );
		};
		// TIFF, big-endian. IFD0 holds one entry (GPS pointer); the GPS IFD holds version, refs, lat and lng.
		$tiff  = 'MM' . pack( 'nN', 42, 8 );
		$tiff .= pack( 'n', 1 ) . pack( 'nnNN', 0x8825, 4, 1, 26 ) . pack( 'N', 0 );
		$tiff .= pack( 'n', 5 );
		$tiff .= pack( 'nnN', 0x0000, 1, 4 ) . "\x02\x02\x00\x00";
		$tiff .= pack( 'nnN', 0x0001, 2, 2 ) . ( $lat < 0 ? 'S' : 'N' ) . "\x00\x00\x00";
		$tiff .= pack( 'nnNN', 0x0002, 5, 3, 92 );
		$tiff .= pack( 'nnN', 0x0003, 2, 2 ) . ( $lng < 0 ? 'W' : 'E' ) . "\x00\x00\x00";
		$tiff .= pack( 'nnNN', 0x0004, 5, 3, 116 );
		$tiff .= pack( 'N', 0 );
		$tiff .= $dms( $lat ) . $dms( $lng );
		$app1  = "\xFF\xE1" . pack( 'n', strlen( $tiff ) + 8 ) . "Exif\x00\x00" . $tiff;

		// APP0 (JFIF) stays first when present; the EXIF block follows it.
		if ( strlen( $keep ) > 4 && "\xFF\xE0" === substr( $keep, 2, 2 ) ) {
			$app0 = substr( $keep, 2, unpack( 'n', substr( $keep, 4, 2 ) )[1] + 2 );
			$out  = "\xFF\xD8" . $app0 . $app1 . substr( $keep, 2 + strlen( $app0 ) ) . $rest;
		} else {
			$out = "\xFF\xD8" . $app1 . substr( $keep, 2 ) . $rest;
		}
		return false !== file_put_contents( $path, $out ); // phpcs:ignore WordPress.WP.AlternativeFunctions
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
