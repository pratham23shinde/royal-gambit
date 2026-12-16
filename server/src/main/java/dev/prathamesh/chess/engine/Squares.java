package dev.prathamesh.chess.engine;

/** Square indexing: a1 = 0, h1 = 7, a8 = 56, h8 = 63. */
public final class Squares {

    private Squares() {
    }

    public static int index(int file, int rank) {
        return rank * 8 + file;
    }

    public static int file(int sq) {
        return sq % 8;
    }

    public static int rank(int sq) {
        return sq / 8;
    }

    public static boolean onBoard(int file, int rank) {
        return file >= 0 && file < 8 && rank >= 0 && rank < 8;
    }

    public static String name(int sq) {
        return "" + (char) ('a' + file(sq)) + (rank(sq) + 1);
    }

    public static int parse(String name) {
        if (name == null || name.length() != 2) {
            throw new IllegalArgumentException("Bad square: " + name);
        }
        int file = name.charAt(0) - 'a';
        int rank = name.charAt(1) - '1';
        if (!onBoard(file, rank)) {
            throw new IllegalArgumentException("Bad square: " + name);
        }
        return index(file, rank);
    }
}
